<script setup lang="ts">
  import { satelliteName, locationLabel, clock } from "../lib/display";
  import { PhMapPin, PhCrosshair, PhArrowRight, PhBroadcast } from "@phosphor-icons/vue";
  import { useCanvas, type Surface } from "../composables/useCanvas";
  import { useTracker } from "../stores/tracker";
  import { compass, featured, rad, type Pass } from "../lib/orbit";
  import { countdown } from "../lib/planner";
  import { overheadPoint } from "../lib/horizon";
  import type { Contact } from "../lib/radar";

  const s = useTracker();

  const surface = ref<HTMLCanvasElement>(),
    filter = toRef(s, "radarFilter");

  const scoped = computed(() => new Set(s.mask));
  const contacts = computed(() => (s.data?.contacts ?? []).filter((c) => scoped.value.has(c.index)));
  const saved = computed(() => new Set(s.saved));
  const visible = computed(() => contacts.value.filter((c) => c.visible));

  const listed = computed(() =>
    filter.value === "All"
      ? contacts.value
      : filter.value === "Visible"
        ? visible.value
        : contacts.value.filter((c) => saved.value.has(s.catalogue[c.index]?.id ?? 0)),
  );

  const nearest = computed(() => listed.value.find((c) => c.index === s.selectedInfo?.index));
  const describe = (id: number) => satelliteName(id, s.byID.get(id)?.name);

  const next = computed(() =>
    s.passes
      .filter((p) => p.visible && p.end.time > s.now && (filter.value !== "Favorites" || saved.value.has(p.id)))
      .slice(0, 3),
  );

  const idOf = (c: Contact) => s.catalogue[c.index]!.id;
  const hits: { x: number; y: number; id: number }[] = [];
  const history = new Map<number, Array<{ t: number; az: number; el: number }>>();
  const request = useCanvas(surface, draw, undefined, () => (s.power ? 1 : 2));

  function choose(id: number) {
    if (!id) return;
    s.select(id, false);
    if (s.haptics) navigator.vibrate?.(10);
    s.panel = "Details";
  }

  function hit(e: MouseEvent) {
    const box = surface.value!.getBoundingClientRect();
    let nearest = 16,
      id = 0;

    for (const pt of hits) {
      const d = Math.hypot(pt.x + box.left - e.clientX, pt.y + box.top - e.clientY);

      if (d <= nearest) {
        nearest = d;
        id = pt.id;
      }
    }

    if (id) choose(id);
  }

  function preview(p: Pass) {
    s.previewPass(p);
  }

  function draw({ ctx, w, h }: Surface) {
    const r = Math.max(10, Math.min(w, h) / 2 - 29),
      cx = w / 2,
      cy = h / 2;
    ctx.translate(cx, cy);

    function circle(x: number, y: number, r: number, color: string, fill = false) {
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);

      if (fill) {
        ctx.fillStyle = color;
        ctx.fill();
      } else {
        ctx.strokeStyle = color;
        ctx.stroke();
      }
    }

    const gradient = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
    gradient.addColorStop(0, "#143854");
    gradient.addColorStop(0.8, "#091d30");
    gradient.addColorStop(1, "#0a293a");
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fillStyle = gradient;
    ctx.fill();
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.lineWidth = 1;

    for (let i = 0; i < 360; i += 3) {
      const angle = i * rad,
        x = -Math.sin(angle),
        y = -Math.cos(angle);
      ctx.beginPath();
      const major = i % 45 === 0;
      ctx.moveTo(x * (major ? 0 : r - (i % 15 === 0 ? 8 : 3)), y * (major ? 0 : r - (i % 15 === 0 ? 8 : 3)));
      ctx.lineTo(x * r, y * r);
      ctx.strokeStyle = major ? "#88c7e442" : "#9cebd376";
      ctx.stroke();

      if (major) {
        ctx.font = i % 90 === 0 ? "bold 13px system-ui" : "10px system-ui";
        ctx.fillStyle = i === 0 ? "#79f6d9" : "#bbd2e9";
        ctx.fillText(compass(i), x * (r + 16), y * (r + 16));
      }
    }

    for (const elevation of [0, 30, 60]) {
      const radius = r * (1 - elevation / 90);
      circle(0, 0, radius, elevation ? "#659bb566" : "#79f6d98c");
      ctx.fillStyle = "#bbd4e2";
      ctx.font = "11px system-ui";
      ctx.fillText(elevation + "°", 16, 6 - radius);
    }

    ctx.setLineDash([3, 5]);
    circle(0, 0, r * (1 - s.minimum / 90), "#f7c67b85");
    ctx.setLineDash([]);
    circle(0, 0, 3, "#e6f7ff", true);
    circle(0, 0, 7, "#bcf1ff88");
    hits.length = 0;
    const frame = s.data;
    if (!frame) return;
    const accent = new Set([...s.saved, ...featured, s.selected]);
    const highlighted: Contact[] = [];

    const paint = (c: Contact) => {
      const id = idOf(c),
        selected = id === s.selected,
        priority = accent.has(id);
      const [x, y] = overheadPoint(c.az, c.el, 0, r);
      const color = selected
        ? "#ffcd82"
        : c.visible
          ? "#71ffda"
          : priority
            ? "#b3caff"
            : c.lit
              ? "#a0c7e094"
              : "#7488ab66";
      hits.push({ x: x + cx, y: y + cy, id });
      const tail = history.get(id) ?? [];
      if (tail.length && Math.abs(tail.at(-1)!.t - frame.time) > 45000) tail.length = 0;
      if (tail.at(-1)?.t !== frame.time) tail.push({ t: frame.time, az: c.az, el: c.el });
      if (tail.length > 12) tail.shift();
      history.set(id, tail);

      if (s.showPath && tail.length > 1) {
        ctx.strokeStyle = color;
        ctx.globalAlpha = 0.67;
        ctx.lineWidth = priority ? 1.6 : 1;
        ctx.beginPath();
        for (const p of tail) ctx.lineTo(...overheadPoint(p.az, p.el, 0, r));
        ctx.stroke();
        ctx.globalAlpha = 1;
      }

      ctx.lineWidth = 1.3;
      const size = selected ? 4.4 : priority ? 3.5 : c.visible ? 2.25 : c.low ? 1.44 : 1;
      if (priority || c.visible) circle(x, y, size + 3, color.slice(0, 7) + "28", true);
      circle(x, y, size, color, true);
      if (priority) circle(x, y, size + 4, color);

      if (selected) {
        ctx.textAlign = x > 0 ? "right" : "left";
        ctx.lineWidth = 4;
        ctx.strokeStyle = "#051423";
        ctx.font = "bold 12px system-ui";
        const name = describe(s.selected).slice(0, 26),
          dx = x + (x > 0 ? -12 : 12);
        ctx.strokeText(name, dx, y);
        ctx.fillStyle = color;
        ctx.fillText(name, dx, y);
      }
    };

    for (const c of listed.value) {
      if (!s.catalogue[c.index]) continue;
      if (c.visible || accent.has(idOf(c))) highlighted.push(c);
      else paint(c);
    }

    highlighted.sort((a, b) => Number(accent.has(idOf(a))) - Number(accent.has(idOf(b)))).forEach(paint);
    for (const [id, tail] of history) if (Math.abs(tail.at(-1)!.t - frame.time) > 45000) history.delete(id);
  }

  watch([listed, () => s.selected, () => s.showPath, () => s.minimum, saved], request);

  watch(
    () => s.place,
    () => history.clear(),
  );
</script>

<template>
  <section class="radar-view">
    <button
      v-if="!s.place"
      class="glass site-radar"
      @click="s.panel = 'Location'"
    >
      <PhMapPin />
      Set radar location
    </button>
    <template v-else>
      <div class="radar-scope">
        <div class="radar-filter glass">
          <button
            v-for="f in ['All', 'Visible', 'Favorites'] as const"
            :key="f"
            :aria-pressed="filter === f"
            @click="filter = f"
          >
            {{ f === "Visible" ? "Possible" : f }}
            <span v-if="f !== 'Favorites'">{{ f === "All" ? contacts.length : visible.length }}</span>
          </button>
        </div>

        <canvas
          ref="surface"
          role="img"
          :aria-label="listed.length + ' satellites above the horizon. North up, east left.'"
          @click="hit"
        />

        <div
          v-if="!listed.length && s.data?.contacts"
          class="radar-guide"
        >
          {{
            filter === "Favorites"
              ? "No favorites overhead"
              : filter === "Visible"
                ? "No possible sightings right now"
                : "No overhead objects in this group"
          }}
        </div>
        <div
          v-else
          class="radar-guide"
        >
          <i />
          Possible sighting
          <span>·</span>
          East left · Center overhead
        </div>
      </div>

      <div
        v-if="!s.panel"
        class="radar-strip glass"
      >
        <button
          class="radar-place"
          @click="s.panel = 'Location'"
        >
          <PhBroadcast />
          {{ locationLabel(s.place) }}
          <PhMapPin />
        </button>

        <button
          v-if="nearest"
          @click="choose(s.selected)"
        >
          {{ describe(s.selected) }} · {{ compass(nearest.az) }} {{ Math.round(nearest.el) }}°
          <PhCrosshair />
        </button>

        <small>
          {{ s.live ? "Upcoming sightings · tracked objects" : "Simulation · upcoming times are live" }}
        </small>

        <button
          v-for="p in next"
          :key="p.id + '-' + p.start.time"
          @click="preview(p)"
        >
          <span>
            {{ describe(p.id) }}
            <small>{{ clock(p.start.time) }} · {{ compass(p.start.az) }} → {{ compass(p.end.az) }}</small>
          </span>
          <b>{{ countdown(p.start.time - s.now) }}</b>
        </button>

        <button
          v-if="!next.length"
          @click="s.panel = 'Passes'"
        >
          {{ s.calculating ? "Checking passes…" : "No match · See all passes" }}
          <PhArrowRight />
        </button>
      </div>
    </template>
  </section>
</template>

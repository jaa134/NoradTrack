<script setup lang="ts">
  import { computed, ref, toRef, watch } from "vue";
  import { satelliteName, locationLabel, clock } from "../lib/display";
  import { PhMapPin, PhArrowRight, PhBroadcast } from "@phosphor-icons/vue";
  import { useCanvas, type Surface } from "../composables/useCanvas";
  import { usePlotNavigation } from "../composables/usePlotNavigation";
  import { useTracker } from "../stores/tracker";
  import { compass, featured, rad } from "../lib/orbit";
  import { countdown } from "../lib/planner";
  import { overheadPoint } from "../lib/horizon";
  import { fitPlot, type Point } from "../lib/plotViewport";

  const s = useTracker();

  const surface = ref<HTMLCanvasElement>();
  const scope = ref<HTMLElement>();
  const filter = toRef(s, "radarFilter");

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

  const selectedContact = computed(() => {
    const index = s.selectedInfo?.index;
    return listed.value.find((contact) => contact.index === index);
  });

  const describe = (id: number) => satelliteName(id, s.byID.get(id)?.name);

  const next = computed(() =>
    s.passes
      .filter((p) => p.visible && p.end.time > s.now && (filter.value !== "Favorites" || saved.value.has(p.id)))
      .slice(0, 3),
  );

  // Cache positions in horizon radii. Moving the viewport only needs a scale
  // and translation, even with thousands of contacts and their motion trails.
  const dots = computed(() => {
    const { catalogue, selected } = s;
    const accent = new Set([...s.saved, ...featured, selected]);

    const points = listed.value.map((contact) => {
      const id = catalogue[contact.index]?.id;
      const [x, y] = overheadPoint(contact.az, contact.el);
      const priority = id !== undefined && accent.has(id);
      const layer = id === selected ? 3 : priority ? 2 : contact.visible ? 1 : 0;
      return { id, contact, x, y, priority, layer };
    });

    return points.sort((a, b) => a.layer - b.layer);
  });

  const hits: (Point & { id: number })[] = [];
  const history = new Map<number, (Point & { time: number })[]>();

  function recordTrails() {
    const time = s.data?.time;
    if (time === undefined) return;

    for (const [id, trail] of history) {
      if (Math.abs(trail.at(-1)!.time - time) > 45000) history.delete(id);
    }

    for (const { id, x, y } of dots.value) {
      if (!id) continue;
      const trail = history.get(id) ?? [];
      if (trail.at(-1)?.time === time) continue;
      trail.push({ x, y, time });
      if (trail.length > 12) trail.shift();
      history.set(id, trail);
    }
  }

  const request = useCanvas(
    surface,
    draw,
    () => [scope.value],
    () => (s.power ? 1 : 2),
  );

  const plot = usePlotNavigation(request, () => {
    const contact = selectedContact.value;
    if (!contact) return;
    const [x, y] = overheadPoint(contact.az, contact.el);
    return { x, y };
  });

  function choose(id: number) {
    if (!id) return;
    s.select(id, false);
    if (s.haptics) navigator.vibrate?.(10);
    s.panel = "Details";
  }

  function hit(e: MouseEvent) {
    if (!plot.wasTap()) return;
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

  function draw({ ctx, w, h }: Surface) {
    // The canvas fills the viewport. Keep fractional grid edges intact so the
    // plotted positions and pointer coordinates share the same origin.
    const frame = scope.value!.getBoundingClientRect();
    const fit = fitPlot(frame.width, frame.top, frame.bottom);
    fit.x += frame.left;

    const { radius: r, x: cx, y: cy } = plot.project(fit);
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
        ctx.fillText(compass(i), x * (r + 12), y * (r + 12));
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
    const { showPath, selected: selectedId } = s;

    for (const dot of dots.value) {
      const { id, contact: c, priority } = dot;
      if (!id) continue;

      const x = dot.x * r,
        y = dot.y * r;
      const px = x + cx,
        py = y + cy;
      if (px < -10 || px > w + 10 || py < -10 || py > h + 10) continue;
      if (px >= 0 && px <= w && py >= 0 && py <= h) hits.push({ x: px, y: py, id });

      const selected = id === selectedId;
      const color = selected
        ? "#ffcd82"
        : c.visible
          ? "#71ffda"
          : priority
            ? "#b3caff"
            : c.lit
              ? "#a0c7e094"
              : "#7488ab66";
      const trail = showPath && history.get(id);

      if (trail && trail.length > 1) {
        ctx.strokeStyle = color;
        ctx.globalAlpha = 0.67;
        ctx.lineWidth = priority ? 1.6 : 1;
        ctx.beginPath();
        for (const p of trail) ctx.lineTo(p.x * r, p.y * r);
        ctx.stroke();
        ctx.globalAlpha = 1;
      }

      ctx.lineWidth = 1.3;
      const size = selected ? 4.4 : priority ? 3.5 : c.visible ? 2.25 : c.low ? 1.44 : 1;
      if (priority || c.visible) circle(x, y, size + 3, color.slice(0, 7) + "28", true);
      circle(x, y, size, color, true);
      if (priority) circle(x, y, size + 4, color);

      if (selected) {
        ctx.textAlign = px > w / 2 ? "right" : "left";
        ctx.lineWidth = 4;
        ctx.strokeStyle = "#051423";
        ctx.font = "bold 12px system-ui";
        const name = describe(id).slice(0, 26),
          dx = x + (px > w / 2 ? -12 : 12);
        ctx.strokeText(name, dx, y);
        ctx.fillStyle = color;
        ctx.fillText(name, dx, y);
      }
    }
  }

  watch(dots, recordTrails, { immediate: true });
  watch([dots, () => s.showPath, () => s.minimum], request);

  watch(
    () => s.place,
    () => {
      history.clear();
      plot.reset();
    },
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
      <div
        ref="scope"
        class="radar-scope"
      >
        <canvas
          ref="surface"
          class="surface"
          role="img"
          tabindex="0"
          :class="{ zoomed: plot.zoom.value > 1 }"
          :aria-label="
            listed.length +
            ' satellites above the horizon. North up, east left. Pinch or use plus and minus to zoom. Drag or use arrows to pan. Home resets the view.'
          "
          v-on="plot.events"
          @click="hit"
        />
      </div>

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
        {{ plot.zoom.value > 1 ? "Drag to pan · North up" : "East left · Center overhead" }}
      </div>

      <div
        v-if="!s.panel"
        class="radar-dock"
      >
        <div class="radar-strip glass">
          <button
            class="radar-place"
            @click="s.panel = 'Location'"
          >
            <PhBroadcast />
            {{ locationLabel(s.place) }}
            <PhMapPin />
          </button>

          <small class="radar-heading">
            <template v-if="!next.length && !s.calculating">No matching passes</template>
            <template v-else-if="s.live">Upcoming sightings</template>
            <template v-else><span>Simulation · </span>Live pass times</template>
          </small>

          <button
            v-for="p in next"
            :key="p.id + '-' + p.start.time"
            class="radar-pass"
            @click="s.previewPass(p)"
          >
            <span>{{ describe(p.id) }}</span>
            <small>{{ clock(p.start.time) }} · {{ compass(p.start.az) }} → {{ compass(p.end.az) }}</small>
            <b>{{ countdown(p.start.time - s.now) }}</b>
          </button>

          <button
            v-if="!next.length"
            class="radar-empty"
            @click="s.panel = 'Passes'"
          >
            {{ s.calculating ? "Checking…" : "See all passes" }}
            <PhArrowRight />
          </button>
        </div>

        <PlotReset
          :zoom="plot.zoom.value"
          @reset="plot.reset"
        />
      </div>
    </template>
  </section>
</template>

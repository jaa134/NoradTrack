<script setup lang="ts">
  import { satelliteName } from "../lib/display";
  import {
    PhCompass,
    PhCrosshair,
    PhCamera,
    PhMountains,
    PhArrowClockwise,
    PhArrowRight,
    PhCaretLeft,
  } from "@phosphor-icons/vue";
  import { endLabel } from "../lib/planner";
  import { useCanvas, type Surface } from "../composables/useCanvas";
  import { useTracker } from "../stores/tracker";
  import { compass } from "../lib/orbit";
  import { skyBackdrop } from "../rendering/skyBackdrop";
  import { frameSky, relative, skySegment, wrap } from "../lib/horizon";
  import { paintSky, skyCache } from "../lib/sky";

  const sky = skyCache();
  const s = useTracker();
  const props = defineProps<{ summary?: HTMLElement; indicators?: HTMLElement }>();

  const surface = ref<HTMLCanvasElement>();
  const guide = ref<HTMLElement>();
  const controls = ref<HTMLElement>();
  let explorer: HTMLElement | null = null;
  let timeline: HTMLElement | null = null;

  const resume = s.skyAim.id === s.selected && !s.passWindow;

  const bearing = ref(s.skyAim.bearing),
    following = ref(resume ? s.skyAim.following : true);

  let target = 0,
    center = 0;

  let drag: { x: number; start: number; span: number } | null = null;
  let reduced = false;

  const current = computed(() => (s.place && s.detail && s.detail.el >= 0 ? s.detail : null));

  const hint = computed(() =>
    !s.place
      ? "Choose an observation point"
      : !s.selected
        ? "Select a satellite"
        : !s.detail
          ? "Updating position…"
          : "Below your horizon",
  );

  const caption = computed(() =>
    current.value
      ? compass(current.value.az) +
        " · " +
        (Math.round(current.value.az) % 360) +
        "° az · " +
        Math.round(current.value.el) +
        "° up"
      : "",
  );

  const arc = computed(() => skySegment(s.skyArc, s.passWindow));

  const bearingName = (az: number) =>
    ["north", "northeast", "east", "southeast", "south", "southwest", "west", "northwest"][
      Math.round((az + 360) / 45) % 8
    ];

  const instruction = computed(() => {
    const pass = s.passWindow;
    if (!pass) return "";
    if (!pass.visible) return "Outside the viewing conditions";
    const seconds = Math.max(0, Math.ceil((pass.end.time - s.time) / 1000));
    if (!seconds) return endLabel(pass);
    const remaining = seconds < 60 ? seconds + "s" : Math.floor(seconds / 60) + "m " + (seconds % 60) + "s";
    return (pass.endReason === "shadow" ? "Shadow in " : "Window ends in ") + remaining;
  });

  const request = useCanvas(surface, draw, () => {
    const main = surface.value?.closest("main");
    explorer = main?.querySelector<HTMLElement>(".actions") ?? null;
    timeline = main?.querySelector("footer") ?? null;
    return [
      surface.value?.parentElement,
      controls.value,
      explorer,
      timeline,
      guide.value,
      props.summary,
      props.indicators,
    ];
  });

  function aimAtObject() {
    if (!following.value || s.skyChart || !current.value) return;
    target = current.value.az;
    if (reduced || Math.abs(relative(target, center)) > 100) center = target;
  }

  function follow() {
    following.value = true;
    aimAtObject();
    request();
  }

  function switchChart(chart: boolean) {
    s.skyChart = chart;
    if (!chart) follow();
    request();
  }

  function begin(e: PointerEvent) {
    if (s.skyChart || !e.isPrimary) return;
    const canvas = surface.value!;
    canvas.setPointerCapture(e.pointerId);

    drag = {
      x: e.clientX,
      start: center,
      span: frameSky(canvas.clientWidth, canvas.clientHeight, center, 0, 1).span,
    };
  }

  function dragSky(e: PointerEvent) {
    if (!drag || !e.isPrimary) return;
    const dx = drag.x - e.clientX;
    if (Math.abs(dx) < 3 && following.value) return;
    following.value = false;
    target = center = wrap(drag.start + (dx * drag.span) / surface.value!.clientWidth);
    request();
  }

  function key(e: KeyboardEvent) {
    if (e.key === "Home") {
      follow();
      return;
    }

    const d = Number(e.key === "ArrowRight") - Number(e.key === "ArrowLeft");
    if (!d) return;
    e.preventDefault();

    if (s.skyChart) bearing.value = wrap(bearing.value + d * 90);
    else {
      following.value = false;
      target = wrap(target + d * 15);
    }

    request();
  }

  function bottom(element?: HTMLElement) {
    return element?.offsetHeight ? element.offsetTop + element.offsetHeight : 0;
  }

  function draw({ ctx, w, h }: Surface) {
    ctx.save();
    const angle = relative(target, center);

    if (reduced || Math.abs(angle) < 0.04) center = target;
    else {
      center = wrap(center + angle * 0.19);
      request();
    }

    const chart = s.skyChart;
    const { point, labels, circle, stroke, scaleLabels } = skyBackdrop(
      { ctx, w, h },
      {
        chart,
        center,
        bearing: bearing.value,
        explorer,
        controlsBottom: Math.max(bottom(controls.value), bottom(props.indicators)),
        card: guide.value ?? props.summary,
        timelineTop: timeline?.offsetTop,
        place: s.place,
        time: s.time,
      },
    );

    if (s.place) {
      const frame = sky(s.place, s.time);
      const avoid = current.value ? [...scaleLabels, point(current.value.az, current.value.el)] : scaleLabels;
      paintSky(ctx, frame, (pt) => point(pt.az, pt.el), w, h, s.showLines, s.showStars, false, avoid);
    }

    if (s.place && s.showPath) {
      let last: { x: number; y: number } | null = null;

      for (const pt of arc.value) {
        if (pt.el < 0) {
          last = null;
          continue;
        }

        const [a, b] = point(pt.az, pt.el);

        if (last && (chart || Math.abs(a - last.x) < w * 0.7)) {
          ctx.beginPath();
          ctx.moveTo(last.x, last.y);
          ctx.lineTo(a, b);
          const future = pt.time > s.time;
          ctx.setLineDash(future ? [5, 5] : []);
          stroke(future ? "#b1ffec" : "#58e9c9", future ? 1.65 : 2.3);
          ctx.setLineDash([]);
        }

        last = { x: a, y: b };
      }

      if (s.passWindow?.endReason === "shadow") {
        const end = s.passWindow.end;
        let previous = point(end.az, end.el);
        ctx.setLineDash([2, 5]);

        for (const pt of s.skyArc) {
          if (pt.time <= end.time || pt.time > end.time + 90000 || pt.el < 0) continue;
          const next = point(pt.az, pt.el);

          if (chart || Math.abs(next[0] - previous[0]) < w * 0.7) {
            ctx.beginPath();
            ctx.moveTo(...previous);
            ctx.lineTo(...next);
            stroke("#afbaff", 1.5);
          }

          previous = next;
        }

        ctx.setLineDash([]);
      }

      if (s.passWindow) {
        for (const mark of [s.passWindow.start, s.passWindow.end]) {
          const [a, b] = point(mark.az, mark.el);
          circle(a, b, 4, "#092331");
          circle(a, b, 2.6, "#adffec");
        }
      }
    }

    if (current.value) {
      const pt = current.value,
        [a, b] = point(pt.az, pt.el);
      const clipped = a < 12 || a > w - 12;

      if (clipped) {
        labels(a < 12 ? "◀" : "▶", a < 12 ? 14 : w - 14, b, "#87fce7", 18);
      } else {
        const glow = ctx.createRadialGradient(a, b, 1, a, b, 26);
        glow.addColorStop(0, "#6fffe87a");
        glow.addColorStop(1, "#6fffe800");
        ctx.fillStyle = glow;
        ctx.fillRect(a - 26, b - 26, 52, 52);
        ctx.beginPath();
        ctx.arc(a, b, 10, 0, Math.PI * 2);
        stroke("#89ffe9ca", 1.2);
        circle(a, b, 4, "#e0fff9");
      }
    }

    ctx.restore();
  }

  onMounted(() => {
    reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (resume && !following.value) target = s.skyAim.center;
    aimAtObject();
    center = target;
    request();
  });

  watch(
    [
      () => s.detail,
      () => s.place,
      () => s.selected,
      () => s.showPath,
      () => s.showStars,
      () => s.showLines,
      () => s.skyChart,
      () => s.skyArc,
      () => s.passWindow,
      bearing,
    ],
    () => {
      aimAtObject();
      request();
    },
  );

  watch([() => s.selected, () => s.passWindow, () => s.place], follow);

  onBeforeUnmount(() => {
    if (!s.passWindow) s.skyAim = { id: s.selected, following: following.value, bearing: bearing.value, center };
  });
</script>

<template>
  <canvas
    ref="surface"
    class="surface sky-surface"
    tabindex="0"
    :aria-label="
      s.skyChart
        ? 'Sky chart. Center is directly overhead.'
        : 'Horizon view. Drag or use arrows to change bearing. Home follows the satellite.'
    "
    @keydown="key"
    @pointerdown="begin"
    @pointermove="dragSky"
    @pointerup="drag = null"
    @pointercancel="drag = null"
  />

  <div
    ref="controls"
    class="ride-controls glass"
    role="group"
    aria-label="Sky view"
  >
    <button
      :aria-pressed="!s.skyChart"
      @click="switchChart(false)"
    >
      <PhMountains size="17" />
      Horizon
    </button>

    <button
      :aria-pressed="s.skyChart"
      @click="switchChart(true)"
    >
      <PhCompass size="17" />
      Chart
    </button>

    <button
      v-if="s.place && s.selected"
      @click="s.openFinder()"
    >
      <PhCamera size="17" />
      Finder
    </button>

    <button
      v-if="s.skyChart"
      class="icon"
      aria-label="Rotate sky chart"
      @click="bearing = (bearing + 90) % 360"
    >
      <PhArrowClockwise size="17" />
    </button>
    <button
      v-else
      class="icon"
      aria-label="Follow satellite"
      title="Follow satellite"
      :aria-pressed="following"
      @click="follow"
    >
      <PhCrosshair size="18" />
    </button>
  </div>

  <div
    v-if="!s.panel && s.passWindow"
    ref="guide"
    class="pass-guide glass"
  >
    <button
      class="pass-back"
      aria-label="Back to forecasts"
      @click="s.panel = 'Passes'"
    >
      <PhCaretLeft />
      <b>{{ satelliteName(s.selected, s.selectedInfo?.name) }}</b>
    </button>

    <span>Pass preview</span>
    <strong v-if="current">Look {{ bearingName(current.az) }} · {{ Math.round(current.el) }}° up</strong>
    <strong v-else>{{ hint }}</strong>
    <small>{{ instruction }}</small>
  </div>
  <div
    v-else-if="!s.panel && (current || !s.place || !s.selected)"
    class="sky-readout glass"
  >
    <template v-if="current">
      <span>{{ caption }}</span>
      <small>
        {{ current.lit ? "Sunlit" : "In Earth’s shadow" }}
      </small>
    </template>
    <button
      v-else
      @click="s.panel = s.place ? 'Search' : 'Location'"
    >
      {{ hint }}
      <PhArrowRight />
    </button>
  </div>
</template>

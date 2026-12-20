<script setup lang="ts">
  import { PhX, PhCamera, PhCompass, PhCrosshair, PhSlidersHorizontal } from "@phosphor-icons/vue";
  import { Vector3 } from "three";
  import { useCanvas, type Surface } from "../composables/useCanvas";
  import { useTracker } from "../stores/tracker";
  import { observerPosition, compass, featured } from "../lib/orbit";
  import { wrap } from "../lib/horizon";
  import { direction, localAxes, paintSky, skyCache } from "../lib/sky";
  import { manualAxes, turnAxes, viewProjection } from "../lib/pointing";
  import { useDeviceSession } from "../composables/useDeviceSession";
  import { finderDevices } from "../tracking/finderDevices";
  import { clock, countdown } from "../lib/planner";
  const s = useTracker(),
    surface = ref<HTMLCanvasElement>(),
    video = ref<HTMLVideoElement>();
  const settings = ref(false);
  const alignmentButton = ref<HTMLButtonElement>();
  function dismissAlignment(event: KeyboardEvent) {
    if (!settings.value || event.key !== "Escape") return;
    event.stopPropagation();
    settings.value = false;
    alignmentButton.value?.focus();
  }
  const az = ref(0),
    el = ref(24),
    offset = ref(0),
    field = ref(68);
  const caption = ref(""),
    message = ref(""),
    guided = ref(true);
  let drag: { x: number; y: number; az: number; el: number } | null = null;
  const request = useCanvas(surface, draw);
  const sky = skyCache();
  const {
    raw,
    camera,
    sensors,
    waiting,
    calibrate,
    requesting,
    toggleCamera,
    stopCamera,
    toggleSensors,
    stopSensors,
    align,
  } = finderDevices({ video, az, el, offset, guided, message, request, s });

  const target = computed(() => {
    const pass = s.target;
    if (s.live && pass && s.now < pass.start.time && (s.chosen || !s.detail || s.detail.el < 0))
      return { az: pass.start.az, el: pass.start.el, now: false };
    if (s.detail && s.detail.el >= 0) return { az: s.detail.az, el: s.detail.el, now: true };
    return null;
  });
  const label = computed(() => {
    const t = target.value;
    if (t?.now)
      return (
        compass(t.az) +
        " " +
        (Math.round(t.az) % 360) +
        "° · " +
        Math.round(t.el) +
        "° up · " +
        (s.detail?.lit ? "Sunlit" : "In shadow")
      );
    if (!s.live) return "Below the horizon at preview time";
    if (t && s.target) {
      const start = s.target.start;
      const date = new Date(start.time).toLocaleDateString(undefined, { weekday: "short" });
      return (
        "Look " +
        compass(t.az) +
        " · " +
        Math.round(t.el) +
        "° up · " +
        date +
        " " +
        clock(start.time) +
        " · " +
        countdown(start.time - s.now)
      );
    }
    if (s.calculating) return "Finding a viewing window…";
    return s.predictionError ? "Prediction unavailable" : "No viewing window in the next 24 h";
  });
  function center() {
    const t = target.value;
    if (t) {
      az.value = t.az;
      el.value = t.el;
      guided.value = true;
    }
    request();
  }
  function begin(e: PointerEvent) {
    if (sensors.value || !e.isPrimary) return;
    surface.value!.setPointerCapture(e.pointerId);
    guided.value = false;
    drag = { x: e.clientX, y: e.clientY, az: az.value, el: el.value };
  }
  function aim(x: number, y: number) {
    az.value = wrap(x);
    el.value = Math.min(90, Math.max(-90, y));
  }
  function move(e: PointerEvent) {
    if (!drag) return;
    const scale = field.value / Math.max(innerWidth, innerHeight);
    aim(drag.az + (drag.x - e.clientX) * scale, drag.el + (e.clientY - drag.y) * scale);
  }
  function key(e: KeyboardEvent) {
    if (sensors.value) return;
    const dx = +(e.key === "ArrowRight") - +(e.key === "ArrowLeft"),
      dy = +(e.key === "ArrowUp") - +(e.key === "ArrowDown");
    if (dx || dy) {
      e.preventDefault();
      guided.value = false;
      aim(az.value + 5 * dx, el.value + 5 * dy);
    }
    if (e.key === "Home") center();
  }
  function draw({ ctx, w, h }: Surface) {
    if (!s.place) return;
    const axes = raw.value ? turnAxes(raw.value, offset.value) : manualAxes(az.value, el.value);
    const { locate, aim } = viewProjection(axes, w, h, field.value);
    caption.value = compass(aim.az) + " " + (Math.round(aim.az) % 360) + "° · " + Math.round(aim.el) + "°";
    const frame = sky(s.place, s.time);
    paintSky(
      ctx,
      frame,
      ({ v }) => {
        const p = locate(v);
        return p.z > 0.01 ? [p.x, p.y] : null;
      },
      w,
      h,
      s.showLines,
      s.showStars,
      true,
    );
    ctx.lineWidth = 1;
    ctx.font = "600 12px system-ui";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.shadowColor = "#021321";
    ctx.shadowBlur = 4;
    const ring = (x: number, y: number, r: number, color: string) => {
      ctx.strokeStyle = color;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.stroke();
    };
    ctx.fillStyle = "#d1edff";
    for (let i = 0; i < 360; i += 2) {
      const p = locate(direction(i, 0));
      if (p.z <= 0) continue;
      ctx.fillRect(p.x, p.y, 2, 2);
      if (i % 30 === 0) ctx.fillText(i % 90 === 0 ? compass(i) : i + "°", p.x, p.y + 15);
    }
    if (s.data) {
      const local = localAxes(s.place),
        observer = new Vector3(...observerPosition(s.place));
      for (const id of new Set([...featured, ...s.saved])) {
        const obj = s.byID.get(id);
        if (!obj || id === s.selected) continue;
        const slot = s.data.slots?.indexOf(obj.index) ?? obj.index;
        if (slot < 0) continue;
        const v = new Vector3()
          .fromArray(s.data.points, 3 * slot)
          .sub(observer)
          .applyMatrix4(local)
          .normalize();
        if (v.z < 0) continue;
        const p = locate(v);
        if (p.z <= 0 || p.x < 0 || p.x > w || p.y < 0 || p.y > h) continue;
        ring(p.x, p.y, 4, "#d3e5fa");
        ctx.fillText(obj.name, p.x, p.y + 14);
      }
    }
    const t = target.value;
    ring(w / 2, h / 2, 19, "#e1f7ffab");
    ring(w / 2, h / 2, 2, "#fff");
    if (!t) return;
    const pt = locate(direction(t.az, t.el));
    const accent = "#77ffda";
    ctx.fillStyle = accent;
    ctx.lineWidth = 2;
    const maxX = w / 2 - 38,
      maxY = Math.max(34, h / 2 - (h < 500 ? 112 : 175));
    if (pt.z > 0 && Math.abs(pt.x - w / 2) < maxX && Math.abs(pt.y - h / 2) < maxY) {
      ring(pt.x, pt.y, 11, accent);
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillText(t.now ? s.selectedInfo?.name || "Target" : "Start looking here", pt.x, pt.y - 28);
    } else {
      const dx = Math.cos(pt.arrow),
        dy = Math.sin(pt.arrow);
      const scale = Math.min(maxX / Math.abs(dx), maxY / Math.abs(dy));
      const x = w / 2 + dx * scale,
        y = h / 2 + dy * scale;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(pt.arrow);
      ctx.beginPath();
      ctx.moveTo(13, 0);
      ctx.lineTo(-10, -10);
      ctx.lineTo(-4, 0);
      ctx.lineTo(-10, 10);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
      ctx.fillText(Math.round(pt.distance) + "°", x - dx * 36, y - dy * 36);
    }
  }
  useDeviceSession(() => {
    stopCamera();
    stopSensors();
  });
  onMounted(() => {
    document.addEventListener("keydown", dismissAlignment);
    if (target.value) center();
    request();
  });
  watch(target, () => {
    if (guided.value && !sensors.value) center();
    request();
  });
  watch([az, el, offset, field, () => s.data, () => s.target, () => s.showLines, () => s.showStars], request);
  onBeforeUnmount(() => {
    document.removeEventListener("keydown", dismissAlignment);
  });
</script>
<template>
  <section class="finder">
    <video
      ref="video"
      :style="{ opacity: camera ? 1 : 0 }"
      autoplay
      muted
      playsinline
    ></video>
    <canvas
      ref="surface"
      class="surface"
      tabindex="0"
      aria-label="Sky finder. Drag or use arrow keys to aim."
      @pointerdown="begin"
      @pointermove="move"
      @pointerup="drag = null"
      @pointercancel="drag = null"
      @keydown="key"
    />
    <div class="finder-top">
      <button
        class="glass icon"
        aria-label="Exit finder"
        @click="s.finder = false"
      >
        <PhX />
      </button>
      <div class="glass aim-label">
        {{ caption }}
        <small>
          {{ sensors ? (calibrate ? "Relative · align north" : "Device compass") : "Manual · drag to aim" }}
        </small>
      </div>
      <button
        ref="alignmentButton"
        class="glass icon"
        aria-label="Alignment settings"
        :aria-expanded="settings"
        @click="settings = !settings"
      >
        <PhSlidersHorizontal />
      </button>
    </div>
    <div
      v-if="settings"
      class="finder-settings glass"
    >
      <label>
        Field of view · {{ field }}°
        <input
          v-model.number="field"
          type="range"
          min="35"
          max="110"
        />
      </label>
      <template v-if="sensors">
        <label>
          Heading offset · {{ offset }}°
          <input
            v-model.number="offset"
            type="range"
            min="-180"
            max="180"
          />
        </label>
        <button
          class="row"
          @click="align"
        >
          I’m facing north · Align
        </button>
      </template>
      <label class="row">
        Stars
        <input
          v-model="s.showStars"
          type="checkbox"
        />
      </label>
      <label class="row">
        Constellations
        <input
          v-model="s.showLines"
          type="checkbox"
        />
      </label>
      <small>
        Match known stars to adjust alignment. Compass and lens estimates can drift. Camera video stays on your device.
      </small>
    </div>
    <div class="finder-bottom glass">
      <div class="finder-subject">
        <span>{{ s.selected === 48274 ? "Tiangong" : s.selectedInfo?.name }}</span>
        <small>{{ s.live ? "LIVE" : "PREVIEW · " + clock(s.time) }}</small>
      </div>
      <div class="finder-status">{{ label }}</div>
      <div
        v-if="message || calibrate"
        role="status"
        class="finder-message"
      >
        {{ message || "Face north and align in settings before following the arrow." }}
      </div>
      <div class="finder-actions">
        <button
          :aria-pressed="camera"
          :disabled="requesting"
          @click="toggleCamera"
        >
          <PhCamera />
          {{ requesting ? "Opening…" : camera ? "Stop" : "Camera" }}
        </button>
        <button
          :aria-pressed="sensors"
          @click="toggleSensors"
        >
          <PhCompass />
          {{ waiting ? "Waiting…" : sensors ? "Manual" : "Compass" }}
        </button>
        <button
          v-if="!sensors"
          class="icon"
          :disabled="!target"
          title="Center target"
          aria-label="Center target"
          @click="center"
        >
          <PhCrosshair />
        </button>
        <button
          v-else
          @click="align"
        >
          Align N
        </button>
      </div>
      <small
        v-if="!camera && !settings"
        class="video-note"
      >
        Camera uses live time. Video stays on this device.
      </small>
    </div>
  </section>
</template>

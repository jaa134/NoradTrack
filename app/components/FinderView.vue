<script setup lang="ts">
  import { finderPhase } from "../lib/finderGuide";
  import { satelliteName, clock } from "../lib/display";
  import { PhX, PhCaretDown, PhCamera, PhCompass, PhCrosshair, PhSlidersHorizontal } from "@phosphor-icons/vue";
  import { Vector3 } from "three";
  import { useCanvas, type Surface } from "../composables/useCanvas";
  import { useTracker } from "../stores/tracker";
  import { observerPosition, compass, featured } from "../lib/orbit";
  import { wrap } from "../lib/horizon";
  import { direction, localAxes, paintSky, skyCache } from "../lib/sky";
  import { manualAxes, viewProjection } from "../lib/pointing";
  import { useDeviceSession } from "../composables/useDeviceSession";
  import { finderDevices } from "../tracking/finderDevices";
  import { countdown } from "../lib/planner";

  const s = useTracker(),
    surface = ref<HTMLCanvasElement>(),
    video = ref<HTMLVideoElement>();

  const settings = ref(false);
  const settingsButton = ref<HTMLButtonElement>();

  function dismissSettings(event: KeyboardEvent) {
    if (!settings.value || event.key !== "Escape") return;
    event.stopPropagation();
    settings.value = false;
    settingsButton.value?.focus();
  }

  const az = ref(0),
    el = ref(24),
    offset = ref<number>(),
    field = ref(68);

  const caption = ref(""),
    message = ref(""),
    guided = ref(true);

  let drag: { x: number; y: number; az: number; el: number } | null = null;
  const request = useCanvas(surface, draw);
  const sky = skyCache();

  const {
    currentAxes,
    camera,
    sensors,
    waiting,
    accuracy,
    status,
    relativeOnly,
    canAlign,
    alignmentMessage,
    requesting,
    toggleCamera,
    stopCamera,
    toggleSensors,
    stopSensors,
    align,
    resetHeading,
  } = finderDevices({ video, az, el, offset, guided, message, request, s });

  const statusText = {
    manual: "Manual · drag to aim",
    waiting: "Waiting for compass",
    compass: "Device compass",
    limited: "Low accuracy",
    relative: "Relative motion",
    tilt: "No heading",
    interrupted: "Signal paused",
    adjusted: "Adjusted heading",
  };

  const compassEnabled = computed(() => sensors.value || waiting.value);

  function changeCompass(event: Event) {
    // The native checkbox has already flipped. An unsupported device can reject
    // the request without a state change, so let the sensor session drive it.
    (event.target as HTMLInputElement).checked = compassEnabled.value;
    void toggleSensors();
  }

  function adjustHeading(event: Event) {
    offset.value = (event.target as HTMLInputElement).valueAsNumber;
    alignmentMessage.value = "";
  }

  const endedAt = ref<number | null>(null);

  watch(
    () => s.target,
    (_, previous) => {
      if (previous && previous.id === s.selected && s.live && s.now >= previous.end.time)
        endedAt.value = previous.end.time;
    },
    { flush: "sync" },
  );

  const phase = computed(() => finderPhase(s.now, s.live, s.target, endedAt.value));

  const target = computed(() => {
    if (phase.value === "Approaching" && s.target) return { az: s.target.start.az, el: s.target.start.el, now: false };
    if (phase.value === "Upcoming" || phase.value === "Pass complete") return null;
    if (s.detail && s.detail.el >= 0) return { az: s.detail.az, el: s.detail.el, now: true };
    return null;
  });

  const label = computed(() => {
    const pass = s.target;
    const t = target.value;
    if (phase.value === "Pass complete")
      return pass ? "Next sighting in " + countdown(pass.start.time - s.now) : "Viewing window ended";

    if (pass && (phase.value === "Upcoming" || phase.value === "Approaching")) {
      const start = pass.start;
      const date = new Date(start.time).toLocaleDateString(undefined, { weekday: "short" });
      const prefix = phase.value === "Upcoming" ? date + " " + clock(start.time) + " · Starts " : "Look ";
      return prefix + compass(start.az) + " · " + Math.round(start.el) + "° up";
    }

    if (t) {
      const direction = compass(t.az) + " " + (Math.round(t.az) % 360) + "° · " + Math.round(t.el) + "° up";
      if (phase.value === "Visible now") return direction + " · Estimated visibility";
      return direction + " · " + (s.detail?.lit ? "Sunlit" : "In shadow");
    }

    if (!s.live) return "Below the horizon at preview time";
    if (s.calculating || pass) return "Updating position…";
    return s.predictionError ? "Prediction unavailable" : "No viewing window in the next 24 h";
  });

  const remaining = computed(() => {
    if (!s.target) return "";
    if (phase.value === "Visible now") return countdown(s.target.end.time - s.now) + " left";
    if (phase.value === "Upcoming" || phase.value === "Approaching")
      return "In " + countdown(s.target.start.time - s.now);
    return "";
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
    const axes = currentAxes() ?? manualAxes(az.value, el.value);
    const { locate, aim } = viewProjection(axes, w, h, field.value);
    const relative = relativeOnly.value;
    const elevation = Math.round(aim.el) + "°";

    caption.value = relative
      ? "Tilt " + elevation
      : compass(aim.az) + " " + (Math.round(aim.az) % 360) + "° · " + elevation;

    if (!relative) {
      paintSky(
        ctx,
        sky(s.place, s.time),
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
    }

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
      if (!relative && i % 30 === 0) ctx.fillText(i % 90 === 0 ? compass(i) : i + "°", p.x, p.y + 15);
    }

    if (s.data && !relative) {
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
        ctx.fillText(satelliteName(id, obj.name), p.x, p.y + 14);
      }
    }

    const t = target.value;
    ring(w / 2, h / 2, 19, "#e1f7ffab");
    ring(w / 2, h / 2, 2, "#fff");
    if (!t || status.value === "interrupted") return;
    const accent = "#77ffda";

    // Without a north reference, only elevation can be compared to the target.
    if (relative) {
      const difference = Math.round(t.el - aim.el);
      ctx.fillStyle = accent;

      ctx.fillText(
        Math.abs(difference) <= 1
          ? "At target elevation"
          : `Tilt ${difference > 0 ? "up" : "down"} ${Math.abs(difference)}°`,
        w / 2,
        h / 2 - 34,
      );

      return;
    }

    const pt = locate(direction(t.az, t.el));
    ctx.fillStyle = accent;
    ctx.lineWidth = 2;
    const maxX = w / 2 - 38,
      maxY = Math.max(34, h / 2 - (h < 500 ? 112 : 175));

    if (pt.z > 0 && Math.abs(pt.x - w / 2) < maxX && Math.abs(pt.y - h / 2) < maxY) {
      ring(pt.x, pt.y, 11, accent);
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillText(t.now ? satelliteName(s.selected, s.selectedInfo?.name) : "Start position", pt.x, pt.y - 28);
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
    document.addEventListener("keydown", dismissSettings);
    if (target.value) center();
    request();
  });

  watch(sensors, () => {
    drag = null;
  });

  watch(target, () => {
    if (guided.value && !sensors.value) center();
    request();
  });

  watch([az, el, offset, field, () => s.data, () => s.target, () => s.showLines, () => s.showStars], request);

  onBeforeUnmount(() => {
    document.removeEventListener("keydown", dismissSettings);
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
      :aria-label="sensors ? 'Sky finder. Move your device to aim.' : 'Sky finder. Drag or use arrow keys to aim.'"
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
        <small
          role="status"
          :class="{ caution: status === 'limited' || status === 'interrupted' }"
        >
          {{ statusText[status] }}
        </small>
      </div>

      <button
        ref="settingsButton"
        class="glass icon"
        aria-label="Finder settings"
        :aria-controls="settings ? 'finder-settings' : undefined"
        :aria-expanded="settings"
        @click="settings = !settings"
      >
        <PhSlidersHorizontal />
      </button>
    </div>

    <section
      v-if="settings"
      id="finder-settings"
      aria-label="Finder settings"
      class="finder-settings glass"
    >
      <div class="finder-heading">
        <h3>Heading</h3>

        <span
          v-if="accuracy != null && status !== 'interrupted'"
          :class="{ caution: status === 'limited' }"
        >
          Accuracy ±{{ Math.round(accuracy) }}°
        </span>
      </div>

      <label class="row">
        Use device heading
        <input
          type="checkbox"
          :checked="compassEnabled"
          @change="changeCompass"
        />
      </label>

      <details
        v-if="canAlign"
        class="finder-advanced"
      >
        <summary>Advanced alignment <PhCaretDown :size="16" /></summary>

        <div>
          <small>For this session only. Face north with your phone near level to set a reference.</small>

          <label class="finder-slider">
            Heading offset <span>{{ offset ?? 0 }}°</span>

            <input
              aria-label="Heading offset"
              :value="offset ?? 0"
              type="range"
              min="-180"
              max="180"
              :disabled="relativeOnly || status === 'interrupted'"
              @input="adjustHeading"
            />
          </label>

          <button
            :disabled="status === 'interrupted'"
            @click="align"
          >
            Align with north
          </button>

          <button
            :disabled="offset == null"
            @click="resetHeading"
          >
            Reset to device heading
          </button>

          <small
            v-if="alignmentMessage"
            role="status"
          >
            {{ alignmentMessage }}
          </small>
        </div>
      </details>

      <h3>Sky view</h3>

      <label class="finder-slider">
        Field of view <span>{{ field }}°</span>

        <input
          v-model.number="field"
          aria-label="Field of view"
          type="range"
          min="35"
          max="110"
        />
      </label>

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
    </section>

    <div
      class="finder-bottom glass"
      :data-phase="phase"
    >
      <div class="finder-subject">
        <span>{{ satelliteName(s.selected, s.selectedInfo?.name) }}</span>
        <small role="status">{{ phase === "Preview" ? "Preview · " + clock(s.time) : phase }}</small>
      </div>
      <div class="finder-status">
        <span>{{ label }}</span>
        <strong v-if="remaining">{{ remaining }}</strong>
      </div>

      <div
        v-if="message"
        role="status"
        class="finder-message"
      >
        {{ message }}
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
          {{ waiting ? "Waiting…" : "Compass" }}
        </button>

        <button
          v-if="!sensors && target"
          class="icon"
          title="Center target"
          aria-label="Center target"
          @click="center"
        >
          <PhCrosshair />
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

<script setup lang="ts">
  import { finderGuide } from "../lib/finderGuide";
  import { satelliteName, clock } from "../lib/display";
  import { PhX, PhCaretDown, PhCamera, PhCompass, PhCrosshair, PhSlidersHorizontal } from "@phosphor-icons/vue";
  import { Vector3 } from "three";
  import { useCanvas, type Surface } from "../composables/useCanvas";
  import { useTracker } from "../stores/tracker";
  import { observerPosition, compass, featured } from "../lib/orbit";
  import { wrap } from "../lib/horizon";
  import { direction, localAxes, paintSky, skyCache } from "../lib/sky";
  import { manualAxes, viewProjection } from "../lib/pointing";
  import { drawFinderRing, drawFinderTarget, drawTiltGuide, layoutFinderTarget } from "../rendering/finderTarget";
  import { drawFinderPath, finderPath } from "../rendering/finderPath";
  import { useDeviceSession } from "../composables/useDeviceSession";
  import { finderDevices } from "../tracking/finderDevices";
  import { countdown } from "../lib/planner";

  const s = useTracker(),
    surface = ref<HTMLCanvasElement>(),
    video = ref<HTMLVideoElement>();

  const settings = ref(false);
  const settingsButton = ref<HTMLButtonElement>();
  const statusPanel = ref<HTMLDivElement>();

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
  const request = useCanvas(surface, draw, () => [statusPanel.value]);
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

  const completed = shallowRef<{ end: number; path: ReturnType<typeof finderPath> }>();

  watch(
    () => s.target,
    (_, previous) => {
      if (previous && previous.id === s.selected && s.live && s.now >= previous.end.time) {
        completed.value = { end: previous.end.time, path: finderPath(s.skyArc, previous) };
      }
    },
    { flush: "sync" },
  );

  const guide = computed(() => finderGuide(s.now, s.live, s.target, completed.value?.end ?? null, s.detail));
  const phase = computed(() => guide.value.phase);
  const target = computed(() => guide.value.target);
  const upcomingStart = computed(() => (guide.value.isStart ? guide.value.target : null));
  const remaining = computed(() => guide.value.timer);

  const path = computed(() => {
    if (!s.showPath) return [];
    if (phase.value === "Pass complete") return completed.value?.path ?? [];
    return finderPath(s.skyArc, s.live ? s.target : s.passWindow);
  });

  const targetName = computed(() =>
    upcomingStart.value ? "Start position" : satelliteName(s.selected, s.selectedInfo?.name),
  );

  const label = computed(() => {
    const pass = s.target;
    if (phase.value === "Pass complete")
      return pass ? "Next sighting in " + countdown(pass.start.time - s.now) : "Viewing window ended";

    const start = upcomingStart.value;

    if (start) {
      const direction = compass(start.az) + " · " + Math.round(start.el) + "° up";
      if (phase.value === "Approaching") return "Look " + direction;

      const date = new Date(start.time).toLocaleDateString(undefined, { weekday: "short" });
      return date + " " + clock(start.time) + " · " + direction;
    }

    const t = target.value;

    if (t) {
      const direction = compass(t.az) + " " + (Math.round(t.az) % 360) + "° · " + Math.round(t.el) + "° up";
      if (phase.value === "Visible now") return direction + " · Estimated visibility";
      return direction + " · " + (s.detail?.lit ? "Sunlit" : "In shadow");
    }

    if (!s.live) return "Below the horizon at preview time";
    if (s.calculating || pass) return "Updating position…";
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

  function draw(frame: Surface) {
    if (!s.place) return;
    const { ctx, w, h } = frame;
    const axes = currentAxes() ?? manualAxes(az.value, el.value);
    const { locate, aim } = viewProjection(axes, w, h, field.value);
    const relative = relativeOnly.value;
    const elevation = Math.round(aim.el) + "°";

    caption.value = relative
      ? "Tilt " + elevation
      : compass(aim.az) + " " + (Math.round(aim.az) % 360) + "° · " + elevation;

    const position = status.value === "interrupted" ? null : target.value;
    const projected = position && !relative ? locate(direction(position.az, position.el)) : null;
    const layout = projected ? layoutFinderTarget(frame, projected, statusPanel.value?.offsetTop || h) : null;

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
        layout?.reserved,
      );
    }

    ctx.lineWidth = 1;
    ctx.font = "600 12px system-ui";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.shadowColor = "#021321";
    ctx.shadowBlur = 4;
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
        drawFinderRing(ctx, p.x, p.y, 4, "#d3e5fa");
        ctx.fillText(satelliteName(id, obj.name), p.x, p.y + 14);
      }
    }

    if (!relative && status.value !== "interrupted") {
      const split = position && !guide.value.isStart ? position.time : s.time;
      const marker = layout?.kind === "marker" ? projected : null;
      drawFinderPath(frame, path.value, locate, split, marker);
    }

    drawFinderRing(ctx, w / 2, h / 2, 19, "#e1f7ffab");
    drawFinderRing(ctx, w / 2, h / 2, 2, "#fff");

    if (layout) drawFinderTarget(ctx, layout, targetName.value);
    else if (position) drawTiltGuide(frame, position.el - aim.el);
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

  watch([az, el, offset, field, path, () => s.data, () => s.target, () => s.showLines, () => s.showStars], request);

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

      <label class="row">
        Satellite path
        <input
          v-model="s.showPath"
          type="checkbox"
        />
      </label>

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
      ref="statusPanel"
      class="finder-bottom glass"
      :data-phase="phase"
    >
      <div class="finder-subject">
        <span>{{ satelliteName(s.selected, s.selectedInfo?.name) }}</span>
        <small role="status">{{ phase === "Preview" ? "Preview · " + clock(s.time) : phase }}</small>
      </div>
      <div class="finder-status">
        <span>{{ label }}</span>
        <span
          v-if="remaining"
          role="timer"
        >
          {{ remaining }}
        </span>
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

<script setup lang="ts">
  import {
    PhCaretLeft,
    PhCaretRight,
    PhCrosshair,
    PhMoon,
    PhNavigationArrow,
    PhStar,
    PhSun,
    PhX,
  } from "@phosphor-icons/vue";
  import { computed, ref } from "vue";
  import { clock, satelliteName } from "../lib/display";
  import { compass } from "../lib/orbit";
  import { endLabel } from "../lib/planner";
  import { useTracker } from "../stores/tracker";

  defineProps<{ following?: boolean }>();
  defineEmits<{ details: [event: MouseEvent]; follow: [] }>();

  // Sky uses the card's bounds to keep the compass clear of the actions and forecast.
  const element = ref<HTMLElement>();
  defineExpose({ element });

  const s = useTracker();
  const name = computed(() => satelliteName(s.selected, s.selectedInfo?.name));
  const favorite = computed(() => s.saved.includes(s.selected));
  const focusHint = computed(() => (s.mode === "Globe" || s.mode === "Map" ? s.focusHint : ""));
  const localView = computed(() => s.mode === "Sky" || s.mode === "Radar");
  const preview = computed(() => (s.mode === "Sky" ? s.passWindow : null));

  const showForecast = computed(() => s.mode === "Sky" && s.live && !!s.place && !!s.detail && s.detail.el < 0);

  const nextPass = computed(() => (showForecast.value && s.target && s.target.start.time > s.now ? s.target : null));

  const status = computed(() => {
    if (focusHint.value) return focusHint.value;
    if (localView.value && !s.place) return "Choose a location";

    const detail = s.detail;
    if (!detail) return s.data?.id === s.selected ? "Position unavailable" : "Updating…";

    if (!localView.value) {
      return Math.round(detail.height).toLocaleString() + " km up · " + detail.speed.toFixed(2) + " km/s";
    }

    if (detail.el >= 0) {
      if (preview.value) return "Look " + compass(detail.az) + " · " + Math.round(detail.el) + "° up";
      const azimuth = Math.round(detail.az) % 360;
      return compass(detail.az) + " " + azimuth + "° · " + Math.round(detail.el) + "° up";
    }

    if (!nextPass.value) return showForecast.value && s.calculating ? "Checking passes…" : "Below the horizon";

    const minutes = Math.ceil((nextPass.value.start.time - s.now) / 60000);
    const wait = minutes < 60 ? minutes + " min" : Math.floor(minutes / 60) + "h " + (minutes % 60) + "m";
    return "Next sighting in " + wait;
  });

  const light = computed(() => {
    if (!s.detail || focusHint.value || (localView.value && (!s.place || s.detail.el < 0))) return null;
    return s.detail.lit ? "Sunlit" : "In Earth’s shadow";
  });

  const instruction = computed(() => {
    const pass = preview.value;
    if (!pass) return "";
    if (!pass.visible) return "Outside the viewing conditions";

    const seconds = Math.ceil((pass.end.time - s.time) / 1000);
    if (seconds <= 0) return endLabel(pass);

    const remaining = seconds < 60 ? seconds + "s" : Math.floor(seconds / 60) + "m " + (seconds % 60) + "s";
    return (pass.endReason === "shadow" ? "Shadow in " : "Window ends in ") + remaining;
  });

  function openForecast() {
    if (nextPass.value) {
      s.previewPass(nextPass.value);
      return;
    }

    s.planner.single = true;
    s.planner.day = "";
    s.planner.tab = "7 days";
    s.days = 7;
    s.planner.filter = true;
    s.planner.scroll = 0;
    s.panel = "Passes";
  }
</script>

<template>
  <section
    ref="element"
    class="summary glass"
    aria-label="Selected satellite"
    :class="{ opportunity: showForecast, 'pass-guide': preview }"
  >
    <!-- Keep forecasts above the action row so the buttons stay put as results arrive. -->
    <button
      v-if="preview"
      class="pass-back"
      :aria-label="'Back to forecasts · ' + instruction + ' · ' + name"
      @click="s.panel = 'Passes'"
    >
      <strong><PhCaretLeft :size="14" /> Forecasts</strong>
      {{ " " }}
      <small>{{ instruction }}</small>
    </button>

    <button
      v-else-if="showForecast && (nextPass || !s.calculating)"
      class="opportunity-action"
      @click="openForecast"
    >
      <span v-if="nextPass">
        {{ clock(nextPass.start.time) }} · {{ compass(nextPass.start.az) }} · {{ Math.round(nextPass.peak.el) }}° peak
      </span>
      <span v-else>{{ s.predictionError ? "Forecast unavailable" : "None in 24 hours" }}</span>
      <strong>{{ nextPass ? "Preview" : "7 days" }} <PhCaretRight :size="14" /></strong>
    </button>

    <div class="selection-row">
      <button
        class="quick"
        :title="name + ' · NORAD ' + s.selected"
        @click="$emit('details', $event)"
      >
        <span class="quick-meta">{{ preview ? "Preview" : "Tracking" }} · NORAD {{ s.selected }}</span>
        <span class="object-name">
          <i></i>
          <span class="object-text">{{ name }}</span>
          <PhCaretRight size="15" />
        </span>

        <span
          class="selection-status"
          :class="{ where: focusHint, 'up-next': showForecast }"
        >
          <PhNavigationArrow
            v-if="focusHint"
            size="14"
          />
          <span
            v-else-if="light"
            class="lighting"
            :title="light"
          >
            <component
              :is="s.detail?.lit ? PhSun : PhMoon"
              :size="15"
            />
            <span class="sr-only">{{ light }}</span>
          </span>
          <span>{{ status }}</span>
        </span>
      </button>

      <button
        v-if="focusHint"
        class="icon recenter"
        aria-label="Center selected satellite"
        title="Center selected satellite"
        @click="s.focusToken++"
      >
        <PhCrosshair />
      </button>
      <button
        v-else-if="s.mode === 'Sky' && !s.skyChart && s.place && s.detail && s.detail.el >= 0"
        class="icon"
        aria-label="Follow satellite"
        title="Follow satellite"
        :aria-pressed="following"
        @click="$emit('follow')"
      >
        <PhCrosshair />
      </button>

      <button
        class="icon favorite"
        aria-label="Toggle favorite"
        :title="favorite ? 'Remove from favorites' : 'Add to favorites'"
        :aria-pressed="favorite"
        @click="s.toggleSaved(s.selected)"
      >
        <PhStar :weight="favorite ? 'fill' : 'regular'" />
      </button>

      <button
        class="icon"
        aria-label="Clear selection"
        title="Clear selection"
        @click="s.select(0, false)"
      >
        <PhX />
      </button>
    </div>
  </section>
</template>

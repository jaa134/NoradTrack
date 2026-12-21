<script setup lang="ts">
  import { satelliteName, locationLabel, clock } from "./lib/display";
  import {
    PhMagnifyingGlass,
    PhSlidersHorizontal,
    PhStar,
    PhX,
    PhPlus,
    PhMinus,
    PhCrosshair,
    PhCaretRight,
    PhMapPin,
    PhInfo,
    PhArrowsOutSimple,
    PhArrowsInSimple,
    PhMoonStars,
    PhFilmSlate,
    PhSidebar,
    PhStack,
    PhTarget,
    PhSun,
    PhNavigationArrow,
    PhMoon,
  } from "@phosphor-icons/vue";
  import { useTracker, type Mode } from "./stores/tracker";
  import { catalogLimits } from "./lib/catalogPolicy";
  import { compass } from "./lib/orbit";
  import { useExplorerControls } from "./composables/useExplorerControls";
  import { views } from "./lib/views";

  const s = useTracker();

  const { clean, collapsed, expanded, closeTimelineOutside, setTimeline, toggleClean, pass, playPause, open, onMode } =
    useExplorerControls(s);

  const summary = ref<HTMLElement>();
  const indicators = ref<HTMLElement>();

  const selectedName = computed(() =>
    s.selectedInfo ? satelliteName(s.selected, s.selectedInfo.name) : "No selection",
  );

  const skyForecast = computed(() => s.mode === "Sky" && s.live && s.place && s.detail && s.detail.el < 0);
  const nextPass = computed(() => (skyForecast.value && s.target && s.target.start.time > s.now ? s.target : null));

  const untilPass = computed(() => {
    if (!nextPass.value) return "";
    const mins = Math.ceil((nextPass.value.start.time - s.now) / 60000);
    return mins < 60 ? mins + " min" : Math.floor(mins / 60) + "h " + (mins % 60) + "m";
  });

  function openForecast() {
    if (nextPass.value) s.previewPass(nextPass.value);
    else {
      s.planner.single = true;
      s.planner.day = "";
      s.planner.tab = "7 days";
      s.days = 7;
      s.planner.filter = true;
      s.planner.scroll = 0;
      s.panel = "Passes";
    }
  }

  const groupName = computed(
    () =>
      ({
        all: "All satellites",
        saved: "Favorites",
        gps: "GPS",
        starlink: "Starlink",
        stations: "Stations",
        none: "Surface only",
      })[s.group],
  );

  // Keep the viewport fixed while a touch gesture fades secondary controls.
  const exploring = ref(false);
  let gesture: { id: number; x: number; y: number } | undefined;

  function beginExplore(e: PointerEvent) {
    if (
      e.pointerType !== "touch" ||
      !e.isPrimary ||
      s.panel ||
      clean.value ||
      !(e.target as Element).closest(".surface")
    )
      return;
    gesture = { id: e.pointerId, x: e.clientX, y: e.clientY };
  }

  function moveExplore(e: PointerEvent) {
    if (gesture?.id === e.pointerId && !exploring.value && Math.hypot(e.clientX - gesture.x, e.clientY - gesture.y) > 9)
      exploring.value = true;
  }

  function endExplore() {
    gesture = undefined;
    exploring.value = false;
  }

  watch([() => s.mode, () => s.panel, clean], endExplore);

  onMounted(() => {
    s.start();
    const params = new URLSearchParams(location.search);

    const id = Number(params.get("sat"));
    if (Number.isSafeInteger(id) && id > 0) s.select(id, false);

    const mode = params.get("view");
    if (views.some((v) => v[0] === mode)) s.changeMode(mode as Mode);

    const t = Date.parse(params.get("at") || "");
    if (Number.isFinite(t)) s.jump(t);
  });

  onBeforeUnmount(() => {
    s.stop();
  });
</script>

<template>
  <main
    :class="{ clean, collapsed, expanded, exploring, 'has-pass': !!pass, opened: !!s.panel }"
    :data-mode="s.mode"
    @click="closeTimelineOutside"
    @pointerdown.capture="beginExplore"
    @pointermove.capture="moveExplore"
    @pointerup.capture="endExplore"
    @pointercancel.capture="endExplore"
  >
    <div
      :key="s.mode === 'Globe' || s.mode === 'Ride' ? 'space' : s.mode"
      class="visual"
    >
      <LazyFinderView v-if="s.finder" />
      <LazyRadarView v-else-if="s.mode === 'Radar'" />
      <LazyMapView v-else-if="s.mode === 'Map'" />
      <LazySkyView
        v-else-if="s.mode === 'Sky'"
        :summary="summary"
        :indicators="indicators"
      />
      <LazySpaceView
        v-else
        :key="s.renderVersion"
      />
    </div>

    <header v-show="!clean">
      <div class="brand">
        <button
          class="toggle-side icon"
          :aria-label="collapsed ? 'Expand sidebar' : 'Collapse sidebar'"
          @click="collapsed = !collapsed"
        >
          <PhSidebar />
        </button>

        <img
          src="/orbit.svg"
          width="36"
          height="36"
          alt=""
        />
        Norad
        <span>Track</span>
      </div>

      <nav
        class="glass"
        aria-label="Viewpoint"
      >
        <button
          v-for="[name, icon] in views"
          :key="name"
          :aria-pressed="s.mode === name"
          @click="onMode(name)"
        >
          <component
            :is="icon"
            :size="19"
          />
          {{ name }}
        </button>
      </nav>

      <div class="head-tools">
        <button
          class="icon glass"
          aria-label="Choose observation location"
          title="Observer"
          :class="{ active: s.place }"
          @click="open('Location', $event)"
        >
          <PhMapPin />
        </button>

        <button
          class="icon glass"
          aria-label="Layer settings"
          :aria-expanded="s.panel === 'Layers'"
          @click="open('Layers', $event)"
        >
          <PhSlidersHorizontal />
        </button>

        <button
          class="icon glass"
          aria-label="About NoradTrack"
          @click="open('About', $event)"
        >
          <PhInfo />
        </button>
      </div>
    </header>

    <div
      v-show="!clean"
      class="actions"
      aria-label="Explorer"
    >
      <small class="side-title">Explore</small>

      <button
        class="search glass"
        title="Find a satellite"
        aria-label="Find a satellite"
        @click="open('Search', $event)"
      >
        <PhMagnifyingGlass size="20" />
        <span>Find a satellite</span>
        <kbd aria-hidden="true">/</kbd>
      </button>

      <button
        class="chip glass"
        :title="groupName"
        @click="open('Explore', $event)"
      >
        <span class="status-dot" />
        <PhStack size="18" />
        <span class="group-name">{{ groupName }}</span>
        <b>{{ s.mask.length.toLocaleString() }}</b>
      </button>

      <button
        aria-keyshortcuts="T"
        class="chip glass night-button"
        title="Tonight"
        @click="open('Passes', $event)"
      >
        <PhMoonStars size="18" />
        <span>Tonight</span>
        <kbd aria-hidden="true">T</kbd>
      </button>

      <button
        class="side-only"
        title="Observation point"
        data-panel="location"
        @click="open('Location', $event)"
      >
        <PhMapPin size="18" />
        <span>
          {{ s.place ? locationLabel(s.place) : "Set location" }}
        </span>
      </button>

      <button
        v-if="s.place && s.selected && s.mode !== 'Sky'"
        class="side-only"
        title="Open Finder"
        :aria-label="collapsed ? 'Open Finder' : undefined"
        aria-keyshortcuts="F"
        @click="s.openFinder()"
      >
        <PhTarget size="18" />
        <span>Finder</span>
        <kbd aria-hidden="true">F</kbd>
      </button>

      <button
        class="side-only"
        title="Layers and settings"
        data-panel="layers"
        aria-keyshortcuts="L"
        @click="open('Layers', $event)"
      >
        <PhSlidersHorizontal size="18" />
        <span>Layers</span>
        <kbd aria-hidden="true">L</kbd>
      </button>
    </div>

    <div
      v-if="!clean && !s.panel"
      ref="indicators"
      class="indicators"
      aria-live="polite"
    >
      <button
        v-if="s.error"
        class="glass warning"
        @click="s.load()"
      >
        {{ s.error }} Retry
      </button>

      <span
        v-else-if="!s.data"
        role="status"
        class="glass"
        >{{ s.progress }}</span
      >

      <button
        v-else-if="s.picking"
        class="glass"
        @click="s.cancelPick"
      >
        Pick a point on the map · Cancel
      </button>

      <button
        v-else-if="s.notice"
        class="glass warning"
        @click="s.notice = ''"
      >
        {{ s.notice }} ×
      </button>

      <button
        v-else-if="s.cached"
        class="glass warning"
        @click="s.load()"
      >
        Using saved orbits · Retry
      </button>

      <button
        v-else-if="s.stale || s.objectStale"
        class="glass warning"
        @click="open(s.stale ? 'About' : 'Details', $event)"
      >
        {{ s.stale ? "Catalog" : "Selected orbit" }} over {{ catalogLimits.staleDays }} days old
      </button>

      <span
        v-else-if="s.distant"
        class="glass"
        >Distant preview · Timing less certain</span
      >
    </div>

    <aside
      v-if="s.panel && !clean"
      class="drawer glass"
      :class="{ planner: s.panel === 'Passes' }"
      :aria-label="s.panel"
    >
      <ControlPanel :key="s.panel" />
    </aside>

    <div
      v-if="
        !clean &&
        !(s.mode === 'Sky' && pass) &&
        !s.moonFocus &&
        !s.polarFocus &&
        s.mode !== 'Radar' &&
        s.selectedInfo &&
        !s.panel &&
        !s.picking
      "
      ref="summary"
      class="summary glass"
      :class="{ away: s.focusHint, opportunity: skyForecast }"
    >
      <button
        class="quick"
        @click="open('Details', $event)"
      >
        <small class="quick-meta">Tracking · NORAD {{ s.selected }}</small>
        <span class="object-name">
          <i></i>
          <span class="object-text">{{ selectedName }}</span>
          <PhCaretRight size="15" />
        </span>

        <small
          v-if="s.focusHint && (s.mode === 'Globe' || s.mode === 'Map')"
          class="where"
        >
          <PhNavigationArrow size="14" />
          {{ s.focusHint }}
        </small>
        <small
          v-else-if="skyForecast"
          class="up-next"
        >
          {{ nextPass ? "Next sighting in " + untilPass : s.calculating ? "Checking passes…" : "Below the horizon" }}
        </small>
        <small v-else-if="s.mode === 'Sky'">
          {{
            !s.place
              ? "Choose a location"
              : !s.detail
                ? "Updating…"
                : s.detail.el < 0
                  ? "Below the horizon"
                  : compass(s.detail.az) +
                    " " +
                    (Math.round(s.detail.az) % 360) +
                    "° · " +
                    s.detail.el.toFixed(0) +
                    "° up"
          }}
        </small>
        <small v-else-if="s.detail">
          <component
            :is="s.detail.lit ? PhSun : PhMoon"
            :size="15"
          />
          {{ Math.round(s.detail.height).toLocaleString() }} km up
          <span>·</span>
          {{ s.detail.speed.toFixed(2) }} km/s
        </small>
        <small v-else>{{ s.data?.id === s.selected ? "Position unavailable" : "Updating…" }}</small>
      </button>

      <button
        v-if="s.focusHint && (s.mode === 'Globe' || s.mode === 'Map')"
        class="icon recenter"
        aria-label="Center selected satellite"
        title="Center selected satellite"
        @click="s.focusToken++"
      >
        <PhCrosshair />
      </button>

      <button
        class="icon favorite"
        aria-label="Toggle favorite"
        :aria-pressed="s.saved.includes(s.selected)"
        @click="s.toggleSaved(s.selected)"
      >
        <PhStar :weight="s.saved.includes(s.selected) ? 'fill' : 'regular'" />
      </button>

      <button
        class="icon"
        aria-label="Clear selection"
        title="Clear selection"
        @click="s.select(0, false)"
      >
        <PhX />
      </button>

      <button
        v-if="skyForecast && (nextPass || !s.calculating)"
        class="opportunity-action"
        @click="openForecast"
      >
        <span v-if="nextPass"
          >{{ clock(nextPass.start.time) }} · {{ compass(nextPass.start.az) }} · {{ Math.round(nextPass.peak.el) }}°
          peak</span
        >
        <span v-else>{{ s.predictionError ? "Forecast unavailable" : "None in 24 hours" }}</span>
        <strong>{{ nextPass ? "Preview" : "7 days" }} <PhCaretRight :size="14" /></strong>
      </button>
    </div>

    <div
      v-show="!clean && !s.moonFocus && !s.polarFocus"
      v-if="s.mode === 'Globe' || s.mode === 'Map'"
      class="tools glass"
    >
      <button
        class="icon"
        aria-label="Zoom in"
        @click="s.zoomToken++"
      >
        <PhPlus />
      </button>

      <button
        class="icon"
        aria-label="Zoom out"
        @click="s.zoomToken--"
      >
        <PhMinus />
      </button>

      <button
        class="icon"
        aria-label="Fit Earth"
        @click="s.homeToken++"
      >
        <PhCrosshair />
      </button>
    </div>

    <button
      v-if="s.webgl && !clean && !s.panel && (s.mode === 'Globe' || s.mode === 'Ride')"
      class="cinema-button glass icon"
      title="Cinematic tour"
      aria-label="Cinematic tour"
      @click="s.startTour"
    >
      <PhFilmSlate />
    </button>

    <button
      v-if="!s.finder"
      class="immersive glass icon"
      :aria-label="s.cinematic ? 'Exit cinematic tour' : clean ? 'Show controls' : 'Hide controls'"
      @click="toggleClean"
    >
      <component :is="clean ? PhArrowsInSimple : PhArrowsOutSimple" />
    </button>

    <TimeControls
      :expanded="expanded"
      :clean="clean"
      @update:expanded="setTimeline"
      @toggle="playPause"
    />
  </main>
</template>

<script setup lang="ts">
  import { locationLabel } from "./lib/display";
  import {
    PhMagnifyingGlass,
    PhSlidersHorizontal,
    PhGlobe,
    PhMapPin,
    PhInfo,
    PhArrowsOutSimple,
    PhArrowsInSimple,
    PhMoonStars,
    PhFilmSlate,
    PhSidebar,
    PhStack,
    PhTarget,
  } from "@phosphor-icons/vue";
  import { useTracker } from "./stores/tracker";
  import { catalogLimits } from "./lib/catalogPolicy";
  import { useExplorerControls } from "./composables/useExplorerControls";
  import { useExplorerHistory } from "./composables/useExplorerHistory";
  import { views } from "./lib/views";

  const s = useTracker();
  const isLaunching = ref(true);

  onMounted(s.start);
  onBeforeUnmount(s.stop);
  useExplorerHistory(s);

  const {
    clean,
    collapsed,
    expanded,
    showFitEarth,
    closeTimelineOutside,
    setTimeline,
    toggleClean,
    pass,
    playPause,
    open,
    onMode,
  } = useExplorerControls(s, isLaunching);

  const summary = useTemplateRef<{ element?: HTMLElement }>("summary");
  const sky = useTemplateRef("sky");
  const indicators = ref<HTMLElement>();

  const showTour = computed(() => s.webgl && (s.mode === "Globe" || s.mode === "Ride"));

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
</script>

<template>
  <Transition name="intro">
    <LaunchScreen
      v-if="isLaunching"
      :ready="!!s.data || !!s.error"
      @finish="isLaunching = false"
    >
      {{ s.progress }}
    </LaunchScreen>
  </Transition>

  <main
    :inert="isLaunching"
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
        ref="sky"
        :summary="summary?.element"
        :indicators="indicators"
      />
      <LazySpaceView
        v-else
        :key="s.renderVersion"
        :clean="clean"
      />
    </div>

    <header v-show="!clean">
      <div class="header-start">
        <button
          class="toggle-side icon"
          :aria-label="collapsed ? 'Expand sidebar' : 'Collapse sidebar'"
          @click="collapsed = !collapsed"
        >
          <PhSidebar />
        </button>

        <div class="brand">
          <img
            src="/orbit.svg"
            width="36"
            height="36"
            alt=""
          />
          Norad
          <span>Track</span>
        </div>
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
        <div
          v-if="!s.panel && (showFitEarth || showTour)"
          class="camera-actions"
        >
          <button
            v-if="showTour"
            class="icon glass cinema-button"
            title="Cinematic tour"
            aria-label="Cinematic tour"
            @click="s.startTour"
          >
            <PhFilmSlate />
          </button>

          <button
            v-if="showFitEarth"
            class="icon glass fit-earth"
            title="Fit Earth"
            aria-label="Fit Earth"
            @click="s.homeToken++"
          >
            <PhGlobe />
          </button>
        </div>

        <button
          class="icon glass location-button"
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
          class="icon glass hide-controls"
          aria-label="Hide controls"
          title="Hide controls"
          @click="toggleClean"
        >
          <PhArrowsOutSimple />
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
        :aria-label="groupName + ' · ' + s.mask.length.toLocaleString()"
        @click="open('Explore', $event)"
      >
        <span class="status-dot" />
        <PhStack size="18" />
        <span class="group-name">{{ groupName }}</span>
        {{ " " }}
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
      v-if="!isLaunching && s.panel && !clean"
      class="drawer glass"
      :class="{ planner: s.panel === 'Passes' }"
      :aria-label="s.panel"
    >
      <ControlPanel
        :key="s.panel"
        @hide-controls="toggleClean"
      />
    </aside>

    <SatelliteSummary
      v-if="!clean && !s.moonFocus && !s.polarFocus && s.selectedInfo && !s.panel && !s.picking"
      ref="summary"
      :following="sky?.following"
      @follow="sky?.follow()"
      @details="open('Details', $event)"
    />

    <button
      v-if="clean && !s.finder"
      class="restore-controls glass icon"
      :aria-label="s.cinematic ? 'Exit cinematic tour' : 'Show controls'"
      @click="toggleClean"
    >
      <PhArrowsInSimple />
    </button>

    <TimeControls
      :expanded="expanded"
      :clean="clean"
      @update:expanded="setTimeline"
      @toggle="playPause"
    />
  </main>
</template>

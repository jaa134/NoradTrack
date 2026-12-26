import { catalogLimits, staleOrbit, distantPreview } from "../lib/catalogPolicy";
import { forecasts } from "../tracking/forecast";
import { preferenceState } from "../tracking/preferences";
import { playback } from "../tracking/playback";
import { catalogFeed } from "../tracking/catalog";
import type { Lens } from "../rendering/camera";
import type { GlobeViewState, MapViewState } from "../rendering/framing";
import { defineStore } from "pinia";
import { computed, nextTick, ref, shallowRef, watch } from "vue";
import { includes, type Frame, type Group, type ObjectInfo, type Pass, type Place, type Sample } from "../lib/orbit";

export type Mode = "Radar" | "Globe" | "Map" | "Ride" | "Sky";
export type Panel = "Explore" | "Passes" | "Layers" | "Location" | "Details" | "Search" | "About" | null;

export const useTracker = defineStore("tracker", () => {
  const globeView = shallowRef<GlobeViewState | null>(null);
  const mapView = shallowRef<MapViewState | null>(null);

  const lens = ref<Lens>("Chase");
  const polarFocus = ref(false);
  const webgl = ref(true),
    renderVersion = ref(0);

  const {
    restore,
    power,
    haptics,
    earthFX,
    lightGraphics,
    rideLabels,
    showStars,
    showLines,
    showSun,
    showClouds,
    showPath,
    style,
    saved,
  } = preferenceState();

  const companions = ref(0);

  const planner = ref({
    tab: "Tonight" as "Tonight" | "Next 24 hours" | "7 days",
    day: "",
    single: false,
    filter: true,
    scroll: 0,
    active: null as Pass | null,
  });

  const radarFilter = ref<"All" | "Visible" | "Favorites">("All");
  const focusHint = ref("");
  const skyAim = ref({ center: 0, following: true, id: 0 });
  const layerSections = ref<string[]>([]);

  let pickOrigin: Mode | null = null;
  let fromPlanner = false;

  const layers = ref({
    base: "Dark" as "Dark" | "Light" | "Satellite",
    labels: true,
    clusters: true,
    twilight: true,
    shadow: false,
    plane: false,
    velocity: false,
    formation: false,
    color: "Sunlight" as "Sunlight" | "Altitude" | "Solid",
  });

  // Loading NASA cloud observations is opt-in for each session.
  const observedClouds = ref(false),
    weatherLabel = ref(""),
    detailLabel = ref("");

  const finder = ref(false),
    cinematic = ref(false),
    moonFocus = ref(false);
  const showMoonOrbit = ref(false);
  const footprint = ref(false),
    shells = ref<"Off" | "Low" | "GPS" | "Geostationary">("Off");

  const skyChart = ref(false);
  const passWindow = shallowRef<Pass | null>(null);
  const skyArc = shallowRef<Sample[]>([]);

  const mode = ref<Mode>("Globe"),
    panel = ref<Panel>(null);
  const group = ref<Group>("all"),
    selected = ref(25544);

  const place = ref<Place | null>(null),
    picking = ref(false);

  const catalogue = shallowRef<ObjectInfo[]>([]),
    data = shallowRef<Frame | null>(null),
    path = shallowRef<Sample[]>([]);

  const byID = computed(() => new Map(catalogue.value.map((o, i) => [o.id, { ...o, index: i }])));
  const selectedInfo = computed(() => byID.value.get(selected.value));
  const detail = computed(() => (data.value?.id === selected.value ? data.value.detail : null));
  const mask = computed(() => catalogue.value.flatMap((o, i) => (includes(o, group.value, saved.value) ? [i] : [])));

  const epoch = ref(0),
    error = ref(""),
    notice = ref(""),
    isReady = ref(false);

  const focusToken = ref(0),
    zoomToken = ref(0),
    homeToken = ref(0);

  // History can restore the time, view and satellite together. Let the catalog
  // watcher request the updated frame first. The feed skips a second request
  // while the worker is busy.
  function requestPlaybackFrame() {
    void nextTick(feed.post);
  }

  const { dayLapse, rate, live, time, now, clockText, jump, playPass, realtime, run } = playback(
    passWindow,
    requestPlaybackFrame,
    () => feed.sent(),
    () => {
      if (!rate.value) return 1;
      const interval = power.value ? 3000 : mode.value === "Sky" || mode.value === "Ride" ? 500 : 1000;
      return Math.max(interval, Math.abs(rate.value) * (power.value ? 500 : 125));
    },
  );

  const forecast = forecasts({ mode, panel, place, selected, finder, saved, now });
  const finderPass = computed(() => {
    if (!finder.value || !showPath.value) return null;
    return live.value ? forecast.state.target.value : passWindow.value;
  });

  const stale = computed(() => staleOrbit(epoch.value, now.value));
  const objectStale = computed(() => staleOrbit(selectedInfo.value?.epoch ?? 0, now.value));
  const distant = computed(() => !live.value && distantPreview(now.value, time.value));

  const feed = catalogFeed(
    {
      minimum: forecast.state.minimum,
      mode,
      finder,
      finderPass,
      showPath,
      time,
      rate,
      power,
      saved,
      selected,
      place,
      group,
      mask,
      byID,
      catalogue,
      selectedInfo,
      path,
      skyArc,
      data,
      epoch,
      error,
      isReady,
    },
    forecast.replace,
  );

  const load = feed.load;
  let tick: ReturnType<typeof setInterval>, refresh: ReturnType<typeof setInterval>;

  function previewPass(pass: Pass) {
    select(pass.id, false);
    passWindow.value = pass;
    skyChart.value = false;
    jump(pass.peak.time);
    changeMode("Sky");
  }

  function toggleSaved(id: number) {
    saved.value = saved.value.includes(id) ? saved.value.filter((x) => x !== id) : [...saved.value, id];
  }

  function select(id: number, center = true) {
    if (id !== selected.value) passWindow.value = null;
    if (!id) planner.value.single = false;
    focusHint.value = "";
    selected.value = id;
    if (center) focusToken.value++;
    if (!id && mode.value === "Ride") mode.value = "Globe";
  }

  function changeMode(value: Mode) {
    if (haptics.value && typeof navigator !== "undefined") navigator.vibrate?.(9);
    polarFocus.value = false;
    finder.value = false;
    if (value !== "Globe") moonFocus.value = false;
    if (value === "Ride" && !selected.value) select(25544, false);
    focusHint.value = "";
    mode.value = value;
    picking.value = false;
    pickOrigin = null;
    panel.value = (value === "Radar" || value === "Sky") && !place.value ? "Location" : null;
    fromPlanner = false;
  }

  watch(
    panel,
    (current, previous) => {
      if (current === "Location") fromPlanner = previous === "Passes";
    },
    { flush: "sync" },
  );

  function pickLocation() {
    const origin = mode.value,
      returnToPlanner = fromPlanner;
    changeMode("Map");
    pickOrigin = origin;
    fromPlanner = returnToPlanner;
    picking.value = true;
  }

  function cancelPick() {
    const prior = pickOrigin,
      reopen = fromPlanner;
    picking.value = false;
    if (prior) changeMode(prior);
    if (reopen) panel.value = "Passes";
    fromPlanner = false;
  }

  function observe(p: Place) {
    if (!Number.isFinite(p.lat + p.lon) || Math.abs(p.lat) > 90 || Math.abs(p.lon) > 180) return;
    const metres = p.elevation ?? 0;
    if (!Number.isFinite(metres) || metres < -500 || metres > 9000) return;
    const destination = (picking.value && pickOrigin) || mode.value,
      reopen = fromPlanner;
    place.value = p;
    picking.value = false;
    if (destination !== mode.value) changeMode(destination);
    pickOrigin = null;
    panel.value = reopen || (destination !== "Sky" && destination !== "Radar") ? "Passes" : null;
    fromPlanner = false;
  }

  function visitMoon() {
    changeMode("Globe");
    moonFocus.value = !moonFocus.value;
  }

  function startTour() {
    if (!selected.value) select(25544, false);
    changeMode("Globe");
    moonFocus.value = false;
    cinematic.value = true;
  }

  function openFinder(pass: Pass | null = null) {
    if (!place.value) {
      panel.value = "Location";
      return;
    }

    if (!selected.value) select(25544, false);
    forecast.state.chosen.value = pass ?? passWindow.value;
    changeMode("Sky");
    finder.value = true;
  }

  function start() {
    restore();
    run();
    tick = setInterval(run, 120);
    refresh = setInterval(load, catalogLimits.refreshMs);
    document.addEventListener("visibilitychange", run);
    if (typeof window !== "undefined") window.addEventListener("online", feed.reconnect);
    load();
  }

  function stop() {
    feed.stop();
    forecast.replace();
    clearInterval(tick);
    clearInterval(refresh);
    document.removeEventListener("visibilitychange", run);
    if (typeof window !== "undefined") window.removeEventListener("online", feed.reconnect);
  }

  watch(
    place,
    () => {
      passWindow.value = null;
      planner.value.scroll = 0;
      planner.value.active = null;
      skyAim.value.id = 0;
    },
    { flush: "sync" },
  );

  return {
    mode,
    webgl,
    renderVersion,
    polarFocus,
    earthFX,
    lightGraphics,
    observedClouds,
    weatherLabel,
    detailLabel,

    finder,
    openFinder,
    visitMoon,
    startTour,
    cinematic,
    moonFocus,

    rideLabels,
    showStars,
    showLines,
    showMoonOrbit,
    footprint,
    shells,

    ...forecast.state,
    power,
    haptics,

    layers,

    planner,
    radarFilter,
    skyAim,
    layerSections,
    focusHint,

    pickLocation,
    cancelPick,
    companions,
    globeView,
    mapView,
    lens,

    skyChart,
    passWindow,
    previewPass,
    playPass,
    skyArc,

    style,
    group,
    selected,
    selectedInfo,
    saved,

    catalogue,
    byID,
    data,
    mask,
    path,
    detail,
    place,

    panel,
    picking,
    showPath,
    showSun,
    showClouds,
    time,

    live,
    rate,
    now,
    clockText,
    dayLapse,
    stale,

    objectStale,
    distant,
    cached: feed.cached,
    checkedAt: feed.checkedAt,
    progress: feed.progress,
    epoch,
    error,
    notice,
    isReady,

    focusToken,
    zoomToken,
    homeToken,

    start,
    stop,
    select,
    changeMode,
    observe,
    realtime,
    jump,
    toggleSaved,
    load,
  };
});

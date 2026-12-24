import type Map from "ol/Map.js";
import type MapEvent from "ol/MapEvent.js";
import { equals, type Extent } from "ol/extent.js";
import { watch } from "vue";
import type { Place } from "../lib/orbit";
import { mapExtent } from "../rendering/basemap/grid";
import { globeViewFromMap, mapCoverResolution, maxMapZoom, worldCoverResolution } from "../rendering/framing";
import { sameInsets, sceneInsets, type SceneInsets } from "../rendering/viewport";
import type { useTracker } from "../stores/tracker";

type Options = {
  map: Map;
  reduced: MediaQueryList;
  request: () => void;
};

function padding({ top, right, bottom, left }: SceneInsets) {
  return [top, right, bottom, left];
}

export function useMapCamera(s: ReturnType<typeof useTracker>, { map, reduced, request }: Options) {
  const surface = map.getTargetElement()!;
  const container = surface.parentElement!;
  const view = map.getView();
  const duration = (ms: number) => (reduced.matches ? 0 : ms);

  let insets = sceneInsets(container);
  let worldResolution = worldCoverResolution(surface.clientWidth, surface.clientHeight);
  let mode: "overview" | "restored" | "manual" | "fit" = "overview";
  let pendingFocus: { id: number; reason: "overview" | "selection" } | null = null;
  let layoutPending = false;

  function coverResolution(point: Place) {
    const resolution = mapCoverResolution(surface.clientWidth, surface.clientHeight, point, insets);
    return Math.max(view.getMinResolution(), resolution);
  }

  // Resizing can reapply either framing without canceling a pending selection.
  function openOverview() {
    const point = (s.picking ? null : s.detail) ?? s.place ?? { lon: -27, lat: 20 };
    view.setResolution(coverResolution(point));
    view.setCenter([point.lon, point.lat]);
  }

  function fitEarth() {
    view.fit(mapExtent, { padding: [12, 12, 12, 12] });
  }

  function restore() {
    const saved = s.mapView;
    view.padding = padding(insets);

    if (!saved) {
      if (s.selected && !s.picking && !s.detail) pendingFocus = { id: s.selected, reason: "overview" };
      return openOverview();
    }

    if (saved === "fit") {
      mode = "fit";
      return fitEarth();
    }

    mode = "restored";
    const resolution = view.getResolutionForZoom(saved.zoom);
    view.setResolution(saved.allowMargins ? resolution : Math.min(worldResolution, resolution));
    view.setCenter([saved.center.lon, saved.center.lat]);
  }

  // A gesture takes priority over an orbit still being loaded by the worker.
  function startManualMove() {
    pendingFocus = null;
    mode = "manual";
  }

  function focus() {
    const point = s.detail;
    if (!point || !pendingFocus) return;

    const { id, reason } = pendingFocus;
    pendingFocus = null;
    if (id !== s.selected) return;
    if (reason === "overview") return openOverview();

    mode = "manual";
    view.cancelAnimations();

    view.animate({
      center: [point.lon, point.lat],
      resolution: Math.min(view.getResolution() ?? Infinity, coverResolution(point)),
      duration: duration(420),
    });
  }

  function zoomToCluster(center: number[]) {
    startManualMove();

    view.animate({
      center,
      zoom: Math.min(maxMapZoom, (view.getZoom() ?? 1) + 1.65),
      duration: duration(380),
    });
  }

  function updateLayout() {
    // Changing OpenLayers padding interrupts a zoom. Wait for the final
    // frame, then read the latest layout once even after several resizes.
    layoutPending = view.getAnimating();
    if (layoutPending) return;

    const next = sceneInsets(container);

    if (!sameInsets(next, insets)) {
      const center = view.getCenter();
      insets = next;
      view.padding = padding(insets);
      if (center) view.setCenter(center);
    }

    const previousWorldResolution = worldResolution;
    worldResolution = worldCoverResolution(surface.clientWidth, surface.clientHeight);
    const resolution = view.getResolution();

    if (mode === "fit") {
      fitEarth();
    } else if (mode === "overview") {
      openOverview();
    } else if (resolution && resolution <= previousWorldResolution && resolution > worldResolution) {
      // A panned map should keep filling the window unless the user zoomed out.
      view.setResolution(worldResolution);
    }

    request();
  }

  let lastExtent: Extent | undefined;
  let lastResolution: number | undefined;

  function onMapRender({ frameState }: MapEvent) {
    if (!frameState?.extent) return;
    if (layoutPending && !view.getAnimating()) updateLayout();

    // Tile arrivals and fades do not move the overlay.
    const { extent, viewState } = frameState;
    if (lastExtent && equals(lastExtent, extent) && lastResolution === viewState.resolution) return;

    lastExtent = extent;
    lastResolution = viewState.resolution;
    request();
  }

  function save() {
    // Preserve the original Globe camera when Map was only viewed.
    if (mode === "overview" || mode === "restored") return;

    // A view switch during a zoom should remember the destination.
    if (view.getAnimating()) {
      const { nextCenter, nextResolution } = view.getState();
      view.cancelAnimations();
      if (nextResolution) view.setResolution(nextResolution);
      if (nextCenter) view.setCenter(nextCenter);
    }

    const [lon = 0, lat = 0] = view.getCenter() ?? [];
    const center = { lat, lon };
    const resolution = view.getResolution() ?? worldResolution;
    const longitudeSpan = resolution >= worldResolution ? null : surface.clientWidth * resolution;

    s.mapView =
      mode === "fit" ? "fit" : { center, zoom: view.getZoom() ?? 2, allowMargins: resolution > worldResolution };

    s.globeView = globeViewFromMap(center, longitudeSpan);
  }

  const effects = [
    watch(
      () => s.zoomToken,
      (value, previous) => {
        startManualMove();
        const delta = value > previous ? 1 : -1;
        view.animate({ zoom: (view.getZoom() ?? 0) + delta, duration: duration(200) });
      },
    ),
    watch(
      () => s.homeToken,
      () => {
        pendingFocus = null;
        mode = "fit";
        fitEarth();
      },
    ),
    watch(
      () => s.focusToken,
      () => {
        pendingFocus = { id: s.selected, reason: "selection" };
        focus();
      },
    ),
    watch(() => s.detail, focus),
  ];

  restore();

  // The content box changes with the controls. The surface tracks the window.
  const layout = new ResizeObserver(updateLayout);
  layout.observe(container);
  layout.observe(surface);

  map.on("postrender", onMapRender);
  map.on(["pointerdrag", "dblclick"], startManualMove);
  surface.addEventListener("wheel", startManualMove);
  surface.addEventListener("touchmove", startManualMove);

  function dispose() {
    save();
    layout.disconnect();
    map.un("postrender", onMapRender);
    map.un(["pointerdrag", "dblclick"], startManualMove);
    surface.removeEventListener("wheel", startManualMove);
    surface.removeEventListener("touchmove", startManualMove);
    effects.forEach((stop) => stop());
  }

  return {
    get insets() {
      return insets;
    },
    zoomToCluster,
    dispose,
  };
}

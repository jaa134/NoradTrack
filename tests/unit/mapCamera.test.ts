// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import Map from "ol/Map.js";
import View from "ol/View.js";
import { createPinia, setActivePinia } from "pinia";
import { afterEach, expect, it, onTestFinished, vi } from "vitest";
import { nextTick } from "vue";
import { useMapCamera } from "../../app/composables/useMapCamera";
import { frame, parseCatalog } from "../../app/lib/orbit";
import { mapExtent, mapProjection } from "../../app/rendering/basemap/grid";
import type { MapViewState } from "../../app/rendering/framing";
import { useTracker } from "../../app/stores/tracker";

const station = parseCatalog(readFileSync("tests/fixtures/denver.csv", "utf8"))[0]!;
const orbit = frame([station], Date.parse("2026-12-20T01:06:16Z"), station.info.id, null);

afterEach(() => {
  vi.unstubAllGlobals();
});

function setupMap(saved: MapViewState | null = null) {
  setActivePinia(createPinia());
  const s = useTracker();
  s.selected = station.info.id;
  s.mapView = saved;

  const container = document.createElement("div");
  const target = document.createElement("div");
  container.style.padding = "0px";
  container.append(target);
  Object.defineProperties(target, { clientWidth: { value: 390 }, clientHeight: { value: 844 } });

  // jsdom has no layout engine. Keep OpenLayers' real projection and constraints.
  let resize: () => void;

  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(private readonly notify: () => void) {}

      observe(element: Element) {
        if (element === container) resize = this.notify;
      }

      unobserve() {}
      disconnect() {}
    },
  );

  const view = new View({
    projection: mapProjection,
    extent: mapExtent,
    showFullExtent: true,
    center: [0, 0],
    zoom: 1,
  });
  const map = new Map({ target, view, controls: [], interactions: [] });
  map.setSize([390, 844]);
  onTestFinished(() => map.dispose());

  const reduced = { matches: true } as MediaQueryList;
  const camera = useMapCamera(s, { map, reduced, request: vi.fn() });
  return { s, camera, view, map, resize: () => resize() };
}

it("centers the initial overview when the first orbit arrives", async () => {
  const { s, camera, view } = setupMap();
  s.data = orbit;
  await nextTick();

  expect(view.getCenter()![0]).toBeCloseTo(orbit.detail!.lon);
  camera.dispose();
  expect(s.mapView).toBeNull();
  expect(s.globeView).toBeNull();
});

it("leaves a panned map alone until the user explicitly recenters", async () => {
  const { s, camera, view, map } = setupMap();
  map.dispatchEvent("pointerdrag");
  view.setCenter([50, 0]);
  s.data = orbit;
  await nextTick();
  expect(view.getCenter()![0]).toBeCloseTo(50);

  s.focusToken++;
  await nextTick();
  expect(view.getCenter()![0]).toBeCloseTo(orbit.detail!.lon);
  camera.dispose();
});

it("keeps a restored zoom and ignores further controls after disposal", async () => {
  const saved = { center: { lat: 30, lon: -95 }, zoom: 6, allowMargins: false };
  const { s, camera, view } = setupMap(saved);
  expect(view.getCenter()).toEqual([-95, 30]);
  expect(view.getZoom()).toBeCloseTo(6);

  camera.dispose();
  s.zoomToken++;
  s.homeToken++;
  s.data = orbit;
  await nextTick();
  expect(view.getZoom()).toBeCloseTo(6);
  expect(s.mapView).toEqual(saved);
  expect(s.globeView).toBeNull();
});

it("honors an explicit selection if the layout changes before its orbit arrives", async () => {
  const { s, camera, view, resize } = setupMap("fit");
  s.focusToken++;
  await nextTick();
  resize();
  s.data = orbit;
  await nextTick();

  expect(view.getCenter()![0]).toBeCloseTo(orbit.detail!.lon);
  camera.dispose();
});

it("keeps a cluster zoom when the pending satellite position arrives", async () => {
  const { s, camera, view } = setupMap("fit");
  s.focusToken++;
  await nextTick();

  camera.zoomToCluster([30, 0]);
  const zoom = view.getZoom();
  s.data = orbit;
  await nextTick();

  expect(view.getCenter()![0]).toBeCloseTo(30);
  expect(view.getZoom()).toBe(zoom);
  camera.dispose();
  expect(s.mapView).toMatchObject({ center: { lon: 30 }, zoom });
});

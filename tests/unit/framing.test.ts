import { describe, expect, it } from "vitest";
import View from "ol/View.js";
import { Vector3 } from "three";
import { normal } from "../../app/lib/orbit";
import { mapProjection } from "../../app/rendering/basemap/grid";
import { mapCoverResolution, mapViewFromGlobe, globeViewFromMap, maxMapZoom } from "../../app/rendering/framing";

describe("Map framing", () => {
  it("covers the full screen in either orientation while keeping high-latitude pins clear", () => {
    const portrait = { top: 114, bottom: 205, left: 0, right: 0 };
    const landscape = { top: 110, bottom: 65, left: 0, right: 0 };
    const origin = { lat: 0, lon: 0 };
    expect(mapCoverResolution(390, 664, origin, portrait)).toBeCloseTo(180 / 664);
    expect(mapCoverResolution(844, 390, origin, landscape)).toBeCloseTo(360 / 844);

    const north = mapCoverResolution(844, 390, { lat: 52, lon: 0 }, landscape);
    const south = mapCoverResolution(390, 664, { lat: -52, lon: 0 }, portrait);
    expect((90 - 52) / north).toBeGreaterThanOrEqual(110 + 24);
    expect((90 - 52) / south).toBeGreaterThanOrEqual(205 + 24);
  });

  it("keeps western and eastern pins clear of the desktop sidebar and zoom controls", () => {
    const insets = { top: 132, bottom: 94, left: 264, right: 94 };
    const west = mapCoverResolution(1366, 768, { lat: 30, lon: -130 }, insets);
    const east = mapCoverResolution(1366, 768, { lat: -30, lon: 165 }, insets);
    expect(50 / west).toBeCloseTo(264 + 24);
    expect(15 / east).toBeCloseTo(94 + 24);
  });

  it.each([
    { lat: 0, lon: -179.9 },
    { lat: 0, lon: 180 },
    { lat: 90, lon: 0 },
    { lat: -89.9, lon: 0 },
  ])("limits automatic zoom at the world boundary near %o", (point) => {
    const insets = { top: 132, bottom: 94, left: 264, right: 94 };
    expect(mapCoverResolution(1366, 768, point, insets)).toBeCloseTo(180 / 768 / 2);
  });
});

describe("Globe and Map camera conversion", () => {
  it.each([
    { lat: 38.9, lon: -77.04, width: 1366 },
    { lat: -45, lon: 179.99, width: 390 },
    { lat: 89.95, lon: -155, width: 1920 },
  ])("round trips the direction and scale at $lat, $lon", ({ lat, lon, width }) => {
    const view = new View({ projection: mapProjection });
    const eye = new Vector3(...normal({ lat, lon })).multiplyScalar(1.8);
    const saved = mapViewFromGlobe(eye, width);
    expect(saved.center.lat).toBeCloseTo(lat);
    expect(saved.center.lon).toBeCloseTo(lon);
    expect(saved.allowMargins).toBe(false);

    const span = width * view.getResolutionForZoom(saved.zoom);
    const restored = globeViewFromMap(saved.center, span);
    const position = new Vector3(...restored.direction).multiplyScalar(restored.distance!);
    expect(position.distanceTo(eye)).toBeCloseTo(0);
  });

  it("refits a world overview and limits close views in both directions", () => {
    const center = { lat: 10, lon: -25 };
    expect(globeViewFromMap(center, null)).toEqual({ direction: normal(center), distance: null });
    expect(globeViewFromMap(center, 0.1).distance).toBeCloseTo(1.045);
    expect(mapViewFromGlobe(new Vector3(1.01, 0, 0), 1920).zoom).toBe(maxMapZoom);
  });
});

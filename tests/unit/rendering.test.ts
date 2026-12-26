import { readFileSync } from "node:fs";
import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { nextTick, ref, shallowRef } from "vue";
import * as T from "three";
import type { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { useTracker } from "../../app/stores/tracker";
import { frame, parseCatalog, trail } from "../../app/lib/orbit";
import { createOrbitTrail } from "../../app/rendering/orbitTrail";
import { moonAt } from "../../app/lib/sky";
import { useSpaceCamera } from "../../app/composables/useSpaceCamera";
import { globePose } from "../../app/rendering/camera";
import { createViewpoint } from "../../app/rendering/viewpoint";
import { mapMarkers } from "../../app/rendering/mapMarkers";
import { canvasContext } from "../fixtures/canvas";
import { skyBackdrop } from "../../app/rendering/skyBackdrop";
import { narrowWidth, noInsets, shortHeight } from "../../app/rendering/viewport";

const station = parseCatalog(readFileSync("tests/fixtures/denver.csv", "utf8"))[0]!;
const place = { lat: 39.75, lon: -105 };
const time = Date.parse("2026-12-20T01:06:16Z");

beforeEach(() => {
  setActivePinia(createPinia());
});

function setupScene(globeView: ReturnType<typeof useTracker>["globeView"] = null) {
  const s = useTracker();
  s.globeView = globeView;
  s.selected = station.info.id;
  s.time = s.now = time;
  s.catalogue = [station.info];
  s.data = frame([station], time, s.selected, place);

  const camera = new T.PerspectiveCamera(42, 1, 0.002, 1800);
  const geoPosition = new T.Vector3(0, 0, 3);
  const reduced = { matches: false } as MediaQueryList;
  const options = { camera, geoPosition, reduced, request: vi.fn(), interact: vi.fn(), upgrade: vi.fn() };

  const viewpoint = createViewpoint({
    ...options,
    s,
    aim: ref({ yaw: 0, pitch: 0 }),
    lunar: shallowRef(moonAt(time)),
    canTour: true,
  });

  const controls = {
    enabled: true,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    update: vi.fn(),
    dispose: vi.fn(),
  };

  const navigation = useSpaceCamera(s, { ...options, controls: controls as unknown as OrbitControls });
  navigation.resize(1000, 500);

  return { s, viewpoint, navigation, controls, ...options };
}

describe("selected orbit", () => {
  const points = trail(station, time, place);

  it("fades only past positions and follows the clock in both directions", () => {
    const orbit = createOrbitTrail();
    orbit.update(points, "Sunlight", time);

    const colors = orbit.line.geometry.getAttribute("color") as T.BufferAttribute;
    const center = points.findIndex((point) => point.time === time);
    const rgb = new T.Color().fromBufferAttribute(colors, center);

    expect(colors.getW(0)).toBeGreaterThan(0);
    expect(colors.getW(0)).toBeLessThan(colors.getW(center / 2));
    expect(colors.getW(center / 2)).toBeLessThan(colors.getW(center));
    expect(colors.getW(center)).toBe(1);
    expect(colors.getW(colors.count - 1)).toBe(1);

    const version = colors.version;
    orbit.update(points, "Sunlight", time);
    expect(colors.version).toBe(version);

    orbit.update(points, "Sunlight", time + 15_000);
    expect(colors.getW(center)).toBeLessThan(1);
    expect(new T.Color().fromBufferAttribute(colors, center)).toEqual(rgb);

    orbit.update(points, "Sunlight", time);
    expect(orbit.line.geometry.getAttribute("color")).toBe(colors);
    expect(colors.getW(center)).toBe(1);
  });

  it("reuses matching buffers and only uploads positions for a new prediction", () => {
    const orbit = createOrbitTrail();
    orbit.update(points, "Sunlight", time);

    const geometry = orbit.line.geometry;
    const positions = geometry.getAttribute("position") as T.BufferAttribute;
    const colors = geometry.getAttribute("color") as T.BufferAttribute;
    const positionVersion = positions.version;
    const colorVersion = colors.version;

    orbit.update(points, "Altitude", time);
    expect(positions.version).toBe(positionVersion);
    expect(colors.version).toBeGreaterThan(colorVersion);

    const next = trail(station, time + 30_000, place);
    orbit.update(next, "Altitude", time + 30_000);
    expect(orbit.line.geometry).toBe(geometry);
    expect(geometry.getAttribute("position")).toBe(positions);
    expect(positions.version).toBeGreaterThan(positionVersion);
    expect(positions.getX(0)).toBeCloseTo(next[0]!.p[0]);

    orbit.update(next.slice(1), "Altitude", time + 30_000);
    expect(orbit.line.geometry.getAttribute("position").count).toBe(next.length - 1);
  });
});

describe("camera handoff", () => {
  it("frames Earth between floating controls and keeps manual zoom when they disappear", async () => {
    const { navigation, camera, geoPosition, s } = setupScene();
    const top = 64;
    const bottom = 205;
    navigation.resize(390, 664, { ...noInsets, top, bottom });

    function projectedEarth() {
      navigation.apply(globePose(geoPosition), performance.now() + 2000, false, false);
      camera.updateMatrixWorld();
      const center = new T.Vector3().project(camera);
      return ((1 - center.y) * 664) / 2;
    }

    expect(projectedEarth()).toBeCloseTo((top + 664 - bottom) / 2);
    const diameter = (664 * camera.projectionMatrix.elements[5]) / Math.sqrt(geoPosition.lengthSq() - 1);
    expect(diameter).toBeCloseTo(390 * 0.77);

    s.zoomToken++;
    await nextTick();
    const zoomed = geoPosition.length();
    navigation.resize(390, 664);
    expect(projectedEarth()).toBeCloseTo(332);
    expect(geoPosition.length()).toBe(zoomed);
    navigation.dispose();
  });

  it("restores the same direction but refits a portrait globe when reopened in landscape", () => {
    const portrait = setupScene();
    portrait.navigation.resize(390, 844);
    portrait.navigation.focus();
    portrait.navigation.dispose();
    expect(portrait.s.globeView?.distance).toBeNull();

    const landscape = setupScene(portrait.s.globeView);
    expect(landscape.geoPosition.angleTo(portrait.geoPosition)).toBeCloseTo(0);
    expect(landscape.geoPosition.length()).toBeLessThan(portrait.geoPosition.length());
    landscape.navigation.dispose();
  });

  it("preserves a manual globe zoom across views and requests a filled map", async () => {
    const { navigation, s, geoPosition } = setupScene();
    navigation.resize(390, 844, { ...noInsets, top: 101, bottom: 231 });
    s.zoomToken++;
    await nextTick();
    expect(s.mapView).toMatchObject({ allowMargins: false });
    navigation.dispose();

    const restored = setupScene(s.globeView);
    expect(restored.geoPosition.distanceTo(geoPosition)).toBeCloseTo(0);
    restored.navigation.dispose();
  });

  it("fits the globe against the remaining height on a short landscape screen", () => {
    const { navigation, camera, geoPosition } = setupScene();
    navigation.resize(390, 844, { ...noInsets, top: 101, bottom: 231 });
    navigation.resize(844, 390, { ...noInsets, top: 60, bottom: 79 });
    const diameter = (390 * camera.projectionMatrix.elements[5]) / Math.sqrt(geoPosition.lengthSq() - 1);
    expect(diameter).toBeCloseTo((390 - 60 - 79) * 0.77);
    navigation.dispose();
  });

  it("keeps Earth on the laptop screen center when the sidebar expands or collapses", () => {
    const { navigation, camera, geoPosition } = setupScene();
    const distance = geoPosition.length();
    const insets = { top: 64, right: 90, bottom: 94, left: 260 };
    navigation.resize(1366, 768, insets);
    navigation.apply(globePose(geoPosition), performance.now(), false, false);
    camera.updateMatrixWorld();

    const center = new T.Vector3().project(camera);
    expect(((center.x + 1) * 1366) / 2).toBeCloseTo(683);
    expect(((1 - center.y) * 768) / 2).toBeCloseTo(384);
    const scale = camera.zoom;
    expect(geoPosition.length()).toBeCloseTo(distance);

    navigation.resize(1366, 768, { ...insets, left: 90 });
    expect(new T.Vector3().project(camera).x).toBeCloseTo(0);
    expect(camera.zoom).toBeCloseTo(scale);
    expect(geoPosition.length()).toBeCloseTo(distance);
    navigation.dispose();
  });

  it("keeps the centered globe clear of the wider sidebar in a tall desktop window", () => {
    const { navigation, camera, geoPosition } = setupScene();
    const left = 258;
    navigation.resize(1051, 1080, { top: 64, right: 88, bottom: 94, left });
    const diameter = (1080 * camera.projectionMatrix.elements[5]) / Math.sqrt(geoPosition.lengthSq() - 1);
    expect((1051 - diameter) / 2).toBeCloseTo(left);
    navigation.dispose();
  });

  it("frames the first fix with the entire Earth visible and leaves subsequent camera input alone", () => {
    const { s, navigation, geoPosition } = setupScene();
    const distance = geoPosition.length();
    navigation.focus();
    expect(geoPosition.length()).toBeCloseTo(distance);
    expect(geoPosition.angleTo(new T.Vector3(...s.detail!.p))).toBeLessThan(0.8);
    geoPosition.set(0, 0, -5);
    navigation.focus();
    expect(geoPosition.toArray()).toEqual([0, 0, -5]);
    navigation.dispose();
  });

  it("transitions to the satellite, adjusts clipping and releases controls", async () => {
    const { s, viewpoint, navigation, controls, camera, upgrade, geoPosition } = setupScene();
    expect(camera.aspect).toBe(2);
    expect(geoPosition.length()).toBeGreaterThan(1);
    const pose = viewpoint.flightPose("Chase")!;
    expect(pose.spacecraft).toBeDefined();
    s.lens = "Chase";
    navigation.apply(pose, performance.now(), true, false);
    expect(navigation.transitioning).toBe(true);
    expect(upgrade).toHaveBeenCalledOnce();
    navigation.apply(pose, performance.now() + 2000, true, false);
    expect(navigation.transitioning).toBe(false);
    expect(controls.enabled).toBe(false);
    expect(camera.near).toBeLessThan(camera.position.length() - 1.00235);
    expect(camera.position.distanceTo(pose.eye)).toBeLessThan(1e-6);
    navigation.apply(globePose(geoPosition), performance.now(), false, false);
    navigation.apply(globePose(geoPosition), performance.now() + 2000, false, false);
    expect(controls.enabled).toBe(true);
    navigation.dispose();
    expect(controls.dispose).toHaveBeenCalledOnce();
    expect(controls.removeEventListener).toHaveBeenCalledWith("change", controls.addEventListener.mock.calls[0]![1]);
    expect(s.globeView?.direction).toEqual(geoPosition.clone().normalize().toArray());
  });

  it.each([1.03, 1.07, 2, 4.17, 6.61, 10, 20])(
    "resolves cloud tops above high terrain from %s Earth radii in Chase",
    (radius) => {
      const { viewpoint, navigation, camera } = setupScene();
      const pose = viewpoint.flightPose("Chase")!;
      pose.eye.setLength(radius);
      navigation.apply(pose, performance.now(), true, false);
      navigation.apply(pose, performance.now() + 2000, true, false);

      // Compare projected depths at the point directly below the camera.
      // Leave several 24-bit depth steps between the two meshes for rounding.
      function depth(surfaceRadius: number) {
        const point = new T.Vector3(0, 0, surfaceRadius - radius);
        return (point.applyMatrix4(camera.projectionMatrix).z + 1) / 2;
      }

      const clouds = depth(1.00235);
      const terrain = depth(1.00139);
      expect(clouds).toBeGreaterThan(0);
      expect(terrain).toBeLessThan(1);
      expect((terrain - clouds) * (2 ** 24 - 1)).toBeGreaterThan(4);
      navigation.dispose();
    },
  );

  it("keeps the camera and map aligned while zooming, focusing and returning home", async () => {
    const { s, navigation, controls, camera, geoPosition, interact } = setupScene();

    camera.position.set(0, 0, -4);
    controls.addEventListener.mock.calls[0]![1]();
    expect(interact).toHaveBeenCalledOnce();
    expect(s.mapView).toMatchObject({ center: { lon: expect.closeTo(90) } });

    s.zoomToken++;
    await nextTick();
    expect(geoPosition.length()).toBeLessThan(4);

    s.focusToken++;
    await nextTick();
    expect(geoPosition.angleTo(new T.Vector3(...s.detail!.p))).toBeCloseTo(0);

    s.showMoonOrbit = true;
    await nextTick();
    expect(geoPosition.length()).toBeCloseTo(200);

    s.shells = "GPS";
    await nextTick();
    expect(geoPosition.length()).toBeGreaterThan(10);

    s.homeToken++;
    await nextTick();
    expect(s.mapView).toBeNull();

    navigation.dispose();
    const after = geoPosition.length();
    s.zoomToken++;
    await nextTick();
    expect(geoPosition.length()).toBe(after);
  });

  it("keeps tour poses finite near the moon and falls back to the globe when tracking is unavailable", () => {
    const { s, viewpoint, navigation } = setupScene();
    expect(viewpoint.lunarPose().eye.length()).toBeGreaterThan(45);

    for (const t of [0, 12000, 16000, 32000, 49999, 59999]) {
      const pose = viewpoint.tour(t, 0);
      expect(pose.eye.length()).toBeGreaterThan(1);
      expect(pose.rotation.length()).toBeCloseTo(1);
      expect(!!pose.spacecraft).toBe(t === 16000);
    }

    s.data = null;
    expect(viewpoint.flightPose()).toBeNull();
    expect(viewpoint.tour(16000, 0).spacecraft).toBeUndefined();
    navigation.dispose();
  });
});

describe("canvas projections", () => {
  it("keeps map hits in sync as clusters split and filters hide the catalog", () => {
    const s = useTracker();
    const ctx = canvasContext();
    const markers = mapMarkers(ctx, s);
    const projection = {
      x: (lon: number) => lon + 180,
      y: (lat: number) => 90 - lat,
      sx: 1,
      sy: 1,
      w: 360,
      h: 180,
      x0: 0,
      y0: 0,
      light: false,
      reserved: [],
    };
    s.layers.labels = false;
    s.layers.clusters = true;
    const count = 301;
    s.catalogue = Array.from({ length: count }, (_, i) => ({ ...station.info, id: i + 1 }));

    s.data = {
      id: 0,
      time,
      detail: null,
      count,
      points: Float32Array.from({ length: count * 3 }, (_, i) => (i % 3 ? 0 : 1)),
    };

    markers.paint(projection);
    expect(markers.hits).toEqual([180, 90, -2]);
    expect(markers.clusterTargets.get(-2)).toEqual([0, 0]);
    expect(ctx.fillText).toHaveBeenCalledWith("301", 180, 94);
    markers.paint({ ...projection, sx: 11, sy: 11 });
    expect(markers.clusterTargets.size).toBe(0);
    expect(markers.hits).toHaveLength(count * 3);
    expect(ctx.globalAlpha).toBe(1);
    s.layers.clusters = false;
    markers.paint(projection);
    expect(markers.clusterTargets.size).toBe(0);
    expect(markers.hits).toHaveLength(count * 3);
    s.group = "none";
    markers.paint(projection);
    expect(markers.hits).toHaveLength(0);
  });

  it.each([
    [390, 844],
    [1360, 860],
    [800, 390],
    [350, 500],
  ])("keeps north and zenith in frame at %i by %i", (w, h) => {
    const ctx = canvasContext();
    const surface = { ctx, w, h };
    const options = {
      center: 0,
      controlsBottom: h <= shortHeight ? 102 : 114,
      card: { offsetTop: h - (h <= shortHeight ? 216 : 318), offsetLeft: 10, offsetWidth: 236 },
      timelineTop: h - (h <= shortHeight ? 87 : 105),
      explorer: { offsetLeft: 20, offsetWidth: 200 },
      place,
      time,
    };
    const horizon = skyBackdrop(surface, options);
    expect(horizon.point(0, 0)[0]).toBeCloseTo(w / 2);
    expect(horizon.point(0, 0)[1]).toBeGreaterThan(horizon.point(0, 90)[1]);
    const chart = skyBackdrop(surface, { ...options, projectChart: (frame) => frame });
    const zenith = chart.point(90, 90);
    expect(zenith[0]).toBeCloseTo(w / 2);
    expect(zenith[1]).toBeGreaterThan(0);
    expect(zenith[1]).toBeLessThan(h);
    expect(chart.point(0, 0)[1]).toBeLessThan(zenith[1]);
    expect(chart.point(90, 0)[0]).toBeLessThan(zenith[0]);
    expect(ctx.fillText).toHaveBeenCalledWith("N", expect.any(Number), expect.any(Number));
  });

  it.each([
    [491, 320, 102, 109, 224, 233],
    [831, 571, 122, 365, 336, 477],
  ])(
    "fits the Sky chart clear of the selected satellite at %i by %i",
    (w, h, controlsBottom, top, width, timelineTop) => {
      const card = { offsetLeft: 10, offsetTop: top, offsetWidth: width };
      const chart = skyBackdrop(
        { ctx: canvasContext(), w, h },
        { center: 0, controlsBottom, card, timelineTop, explorer: null, place, time, projectChart: (frame) => frame },
      );

      const [x, y] = chart.point(0, 90);
      const radius = y - chart.point(0, 0)[1];
      const corner = Math.hypot(Math.max(x - card.offsetLeft - width, 0), Math.max(top - y, 0));
      expect(corner - radius).toBeGreaterThanOrEqual(20);
      expect(x + radius).toBeLessThan(w);
      expect(y + radius).toBeLessThan(timelineTop);
    },
  );

  it("moves the rings, pass and altitude labels together without inheriting the Horizon bearing", () => {
    const ctx = canvasContext();
    const chart = skyBackdrop(
      { ctx, w: 390, h: 844 },
      {
        center: 110,
        controlsBottom: 0,
        projectChart: (fit) => {
          expect(fit).toMatchObject({ x: 195, y: 422 });
          return { x: 142, y: 508, radius: 300 };
        },
        explorer: null,
        place,
        time,
      },
    );

    expect(chart.point(0, 90)).toEqual([142, 508]);
    expect(chart.point(0, 0)).toEqual([142, 208]);
    expect(chart.point(90, 45)[0]).toBeCloseTo(-8);
    expect(ctx.fillText).toHaveBeenCalledWith("N", 142, 196);
    expect(chart.scaleLabels).toHaveLength(3);

    for (const [i, position] of chart.scaleLabels.entries()) {
      expect(ctx.fillText).toHaveBeenCalledWith((i + 1) * 30 + "°", ...position);
    }
  });

  it.each([
    [390, 844, 151, 565, 681],
    [390, 844, 151, 500, 602],
    [320, 568, 102, 349, 433],
    [568, 320, 102, 124, 233],
    [844, 390, 102, 181, 289, 57],
  ])(
    "keeps compass labels clear of the mobile controls at %i by %i",
    (w, h, controlsBottom, cardTop, timelineTop, offsetLeft = 10) => {
      const ctx = canvasContext();
      const surface = { ctx, w, h };
      const options = {
        center: 0,
        controlsBottom,
        card: { offsetTop: cardTop, offsetLeft, offsetWidth: 236 },
        timelineTop,
        explorer: null,
        place,
        time,
      };
      const sky = skyBackdrop(surface, options);
      const edge = w > h ? timelineTop : cardTop;
      expect(sky.point(0, 90)[1]).toBeGreaterThan(controlsBottom);
      expect(ctx.fillText).toHaveBeenCalledWith("N", w / 2, edge - 18);

      for (const [, x, y] of ctx.fillText.mock.calls) {
        if (y >= cardTop) expect(x).toBeGreaterThan(offsetLeft + options.card.offsetWidth);
      }

      for (const [x, y] of sky.scaleLabels) {
        expect(x).toBeLessThan(w - offsetLeft - 50);
        if (y >= cardTop - 12) expect(x).toBeGreaterThan(w / 2);
      }

      const hidden = skyBackdrop(surface, { ...options, controlsBottom: 0 });
      expect(hidden.point(0, 0)[1]).toBeGreaterThan(edge);
    },
  );

  it("keeps canvas and CSS breakpoints aligned", () => {
    const css = readFileSync("app/assets/css/tokens.css", "utf8");
    expect(css).toContain("--narrow (max-width: " + narrowWidth + "px)");
    expect(css).toContain("--short (max-height: " + shortHeight + "px)");
  });
});

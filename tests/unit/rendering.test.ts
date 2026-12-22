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
import { createChaseModel } from "../../app/rendering/chase";
import { disposeScene } from "../../app/rendering/sceneLifecycle";
import { createViewpoint } from "../../app/rendering/viewpoint";
import { mapMarkers } from "../../app/rendering/mapMarkers";
import { skyBackdrop } from "../../app/rendering/skyBackdrop";
import { narrowWidth, shortHeight } from "../../app/rendering/viewport";

const station = parseCatalog(readFileSync("tests/fixtures/denver.csv", "utf8"))[0]!;
const place = { lat: 39.75, lon: -105 };
const time = Date.parse("2026-12-20T01:06:16Z");

beforeEach(() => {
  setActivePinia(createPinia());
});

function setupScene() {
  const s = useTracker();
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

describe("Chase lighting and model lifecycle", () => {
  function setupChase() {
    const scene = new T.Scene();
    const keyLight = new T.DirectionalLight();
    const chase = createChaseModel(scene, keyLight);
    const pose = { position: new T.Vector3(-2, 1, 0), orientation: new T.Quaternion() };
    return { scene, keyLight, chase, pose };
  }

  it("builds a model on demand, reuses it and releases it on replacement", () => {
    const { scene, chase, pose } = setupChase();
    chase.update(undefined, "ISS", 1);
    expect(scene.children).toHaveLength(0);

    chase.update(pose, "ISS", 1);
    const ship = scene.children[0] as T.Mesh<T.BufferGeometry, T.MeshStandardMaterial>;
    const disposeGeometry = vi.spyOn(ship.geometry, "dispose");
    const disposeMaterial = vi.spyOn(ship.material, "dispose");
    const orientation = ship.quaternion.clone();
    expect(ship.position.equals(pose.position)).toBe(true);

    chase.update(undefined, "ISS", 1);
    expect(ship.visible).toBe(false);
    chase.update(pose, "ISS", 0.5);
    expect(scene.children[0]).toBe(ship);
    expect(ship.visible).toBe(true);
    expect(ship.quaternion.equals(orientation)).toBe(true);

    chase.update(pose, "Hubble", 1);
    expect(scene.children).toHaveLength(1);
    expect(scene.children[0]).not.toBe(ship);
    expect(disposeGeometry).toHaveBeenCalledOnce();
    expect(disposeMaterial).toHaveBeenCalledOnce();
    disposeScene(scene, null);
  });

  it("dims through the penumbra and restores the same light on rewind", () => {
    const { scene, keyLight, chase, pose } = setupChase();
    keyLight.position.set(1, 0, 0);

    // At y = 1 the line to the Sun grazes Earth, exposing half the disc.
    function brightness(y: number) {
      pose.position.y = y;
      chase.update(pose, "ISS", 1);
      return keyLight.intensity;
    }

    const levels = [1.02, 1.004, 1, 0.996, 0.98].map(brightness);
    expect(levels[0]).toBeCloseTo(3.4);
    expect(levels[2]).toBeCloseTo(1.86, 2);
    expect(levels[4]).toBeCloseTo(0.32);
    for (let i = 1; i < levels.length; i++) expect(levels[i]).toBeLessThan(levels[i - 1]!);

    expect(brightness(1.004)).toBe(levels[1]);
    disposeScene(scene, null);
  });
});

describe("camera handoff", () => {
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
    expect(camera.near).toBeCloseTo(0.00001, 6);
    expect(camera.position.distanceTo(pose.eye)).toBeLessThan(1e-6);
    navigation.apply(globePose(geoPosition), performance.now(), false, false);
    navigation.apply(globePose(geoPosition), performance.now() + 2000, false, false);
    expect(controls.enabled).toBe(true);
    navigation.dispose();
    expect(controls.dispose).toHaveBeenCalledOnce();
    expect(controls.removeEventListener).toHaveBeenCalledWith("change", controls.addEventListener.mock.calls[0]![1]);
    expect(s.globeEye).toEqual(geoPosition.toArray());
  });

  it("keeps the camera and map aligned while zooming, focusing and returning home", async () => {
    const { s, navigation, controls, camera, geoPosition, interact } = setupScene();

    camera.position.set(0, 0, -4);
    controls.addEventListener.mock.calls[0]![1]();
    expect(interact).toHaveBeenCalledOnce();
    expect(s.mapCenter?.lon).toBeCloseTo(90);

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
    expect(s.mapCenter).toBeNull();
    expect(s.mapZoom).toBeNull();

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

function canvas() {
  const gradient = () => ({ addColorStop: vi.fn() });
  return {
    createLinearGradient: gradient,
    createRadialGradient: gradient,
    beginPath: vi.fn(),
    arc: vi.fn(),
    stroke: vi.fn(),
    fill: vi.fn(),
    closePath: vi.fn(),
    fillRect: vi.fn(),
    fillText: vi.fn(),
    lineTo: vi.fn(),
    moveTo: vi.fn(),
  } as unknown as CanvasRenderingContext2D;
}

describe("canvas projections", () => {
  it("keeps map hits in sync as clusters split and filters hide the catalog", () => {
    const s = useTracker();
    const ctx = canvas();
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
    const ctx = canvas();
    const surface = { ctx, w, h };
    const options = {
      center: 0,
      bearing: 0,
      chart: false,
      controlsBottom: h <= shortHeight ? 102 : 114,
      card: { offsetTop: h - (h <= shortHeight ? 216 : 318), offsetLeft: 10 },
      timelineTop: h - (h <= shortHeight ? 87 : 105),
      explorer: { offsetLeft: 20, offsetWidth: 200 },
      place,
      time,
    };
    const horizon = skyBackdrop(surface, options);
    expect(horizon.point(0, 0)[0]).toBeCloseTo(w / 2);
    expect(horizon.point(0, 0)[1]).toBeGreaterThan(horizon.point(0, 90)[1]);
    const chart = skyBackdrop(surface, { ...options, chart: true });
    const zenith = chart.point(90, 90);
    expect(zenith[0]).toBeCloseTo(w / 2);
    expect(zenith[1]).toBeGreaterThan(0);
    expect(zenith[1]).toBeLessThan(h);
    expect(chart.point(0, 0)[1]).toBeLessThan(zenith[1]);
    expect(chart.point(90, 0)[0]).toBeLessThan(zenith[0]);
    expect(ctx.fillText).toHaveBeenCalledWith("N", expect.any(Number), expect.any(Number));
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
      const ctx = canvas();
      const surface = { ctx, w, h };
      const options = {
        center: 0,
        bearing: 0,
        chart: false,
        controlsBottom,
        card: { offsetTop: cardTop, offsetLeft },
        timelineTop,
        explorer: null,
        place,
        time,
      };
      const sky = skyBackdrop(surface, options);
      const edge = w > h ? timelineTop : cardTop;
      expect(sky.point(0, 90)[1]).toBeGreaterThan(controlsBottom);
      expect(ctx.fillText).toHaveBeenCalledWith("N", w / 2, edge - 18);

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

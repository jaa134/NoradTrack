import { existsSync } from "node:fs";
import { ImageLoader, PerspectiveCamera } from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { normal } from "../../app/lib/orbit";
import { createTerrainCache, type TerrainCache } from "../../app/rendering/terrain/cache";
import { imageryFadeMs } from "../../app/rendering/terrain/fade";
import {
  horizonKey,
  horizonSpan,
  isHorizonTile,
  terrainBudget,
  tileAddress,
  tileGrid,
  tileIndex,
  tilesOverlap,
  tileSpans,
} from "../../app/rendering/terrain/grid";
import { desktopGlobeDetail, projectSurface } from "../../app/rendering/terrain/projection";
import { createTileSelector } from "../../app/rendering/terrain/selection";
import { textureURL, tileURL } from "../../app/rendering/texturePaths";

let selectTiles: ReturnType<typeof createTileSelector>;

beforeEach(() => {
  selectTiles = createTileSelector();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("Terrain grids", () => {
  it("matches geographic coverage across zoom levels even when tile IDs repeat", () => {
    const native = tileIndex(179, -39);
    const overview = tileIndex(179, -39, 8);

    expect(tilesOverlap(native, 1, overview, 8)).toBe(true);
    expect(tilesOverlap(overview, 8, native, 1)).toBe(true);
    expect(tilesOverlap(overview, 8, tileIndex(-179, -39), 1)).toBe(false);
    expect(tilesOverlap(101, 1, 101, 2)).toBe(false);
  });

  it("wraps at the antimeridian and keeps each pole within the grid", () => {
    expect(tileIndex(-180, 90)).toBe(0);
    expect(tileIndex(180, 90)).toBe(0);
    expect(tileIndex(-181, -90)).toBe(1151);
    expect(tileIndex(0, 0)).toBe(600);
    expect(tileIndex(-117.7, 33.6)).toBe(344);
  });

  it("includes the complete surface mosaic and global light maps", () => {
    for (const span of tileSpans) {
      const count = (tileGrid.columns * tileGrid.rows) / (span * span);

      for (let i = 0; i < count; i++) {
        expect(existsSync("public" + tileURL(i, span))).toBe(true);
        expect(existsSync("public" + tileURL(i, span, "Atlas"))).toBe(true);
      }
    }

    for (const size of [1024, 2048, 4096]) {
      expect(existsSync("public" + textureURL("lights-" + size))).toBe(true);
      expect(existsSync("public" + textureURL("atlas/world-" + size))).toBe(true);
    }
  });
});

describe("Terrain selection", () => {
  function rideTiles(camera: PerspectiveCamera, budget: number, viewportHeight: number) {
    return selectTiles(camera, { singleGrid: false, budget, viewportHeight }).ids;
  }

  function globeCamera(lon: number, lat: number, radius: number, aspect = 1450 / 878) {
    const camera = new PerspectiveCamera(42, aspect, 0.001, 50);
    camera.position.set(...normal({ lon, lat })).multiplyScalar(radius);
    camera.lookAt(0, 0, 0);
    return camera;
  }

  it("upgrades a large fitted globe and starts tiles when the first zoom stretches the 4K map", () => {
    const fitted = 3.53;
    const firstZoom = fitted * 0.78;

    expect(desktopGlobeDetail(fitted, 840)).toBe("base");
    expect(desktopGlobeDetail(fitted, 1660)).toBe("global");
    expect(desktopGlobeDetail(3.1, 840)).toBe("global");
    expect(desktopGlobeDetail(3.1, 1660)).toBe("tiles");
    expect(desktopGlobeDetail(firstZoom, 840)).toBe("global");
    expect(desktopGlobeDetail(firstZoom, 1660)).toBe("tiles");
    expect(desktopGlobeDetail(2.6, 840)).toBe("tiles");
    expect(desktopGlobeDetail(8, 1660)).toBe("base");
  });

  it("fits a finer Gulf Coast grid across an ultrawide without raising phone budgets", () => {
    const camera = globeCamera(-93, 29, 1.306, 3440 / 1440);
    camera.zoom = 1280 / 1440;
    camera.updateProjectionMatrix();

    const budget = terrainBudget(3440, false, true);
    const view = { singleGrid: true, viewportHeight: 1440, budget };
    const { span, ids } = selectTiles(camera, view);

    expect(span).toBe(2);
    expect(ids).toContain(tileIndex(-93, 29, span));
    expect(ids.length).toBeGreaterThan(9);
    expect(ids.length).toBeLessThanOrEqual(16);
    expect(terrainBudget(1380, false, true)).toBe(9);
    expect(terrainBudget(390, true, false)).toBe(4);
    expect(terrainBudget(2200, true, true)).toBe(9);
  });

  it("reuses the same selection across frames with equivalent views", () => {
    const camera = globeCamera(-93, 29, 1.306);
    const view = { singleGrid: true, budget: 9, viewportHeight: 878 };
    const initial = selectTiles(camera, view);

    expect(selectTiles(camera, { ...view })).toBe(initial);
  });

  it("tracks both axes when floating controls change without a resize", () => {
    const camera = globeCamera(-93, 29, 1.18, 390 / 844);
    const view = { singleGrid: true, budget: 9, viewportHeight: 844 };
    const centered = selectTiles(camera, view);
    camera.setViewOffset(390, 844, -40, 70, 390, 844);

    const { probe } = projectSurface(camera, 844, true);
    const hit = probe((2 * 40) / 390, (2 * 70) / 844);
    expect(hit?.latitude).toBeCloseTo(29);
    expect(hit?.longitude).toBeCloseTo(-93);
    expect(selectTiles(camera, view)).not.toBe(centered);
  });

  it.each([{ aspect: 0.5 }, { fov: 50 }, { zoom: 1.4 }])("detects a change in projection to %o", (change) => {
    const camera = globeCamera(-93, 29, 1.306);
    const view = { singleGrid: true, budget: 9, viewportHeight: 878 };
    const initial = selectTiles(camera, view);

    Object.assign(camera, change);
    camera.updateProjectionMatrix();
    expect(selectTiles(camera, view)).not.toBe(initial);
  });

  it.each([{ viewportHeight: 1266 }, { singleGrid: false }, { budget: 4 }])(
    "refreshes the selection when the view changes to %o",
    (change) => {
      const camera = globeCamera(-93, 29, 1.306);
      const view = { singleGrid: true, budget: 9, viewportHeight: 878 };
      const initial = selectTiles(camera, view);

      Object.assign(view, change);
      expect(selectTiles(camera, view)).not.toBe(initial);
    },
  );

  it("prioritizes the camera center, respects the budget and ignores empty space", () => {
    const camera = new PerspectiveCamera(55, 2, 0.001, 50);
    camera.position.set(1.4, 0.06, -0.08);
    camera.lookAt(0, 0, 0);

    const ids = rideTiles(camera, 4, 900);
    expect(ids[0]).toBe(tileIndex(3, 2));
    expect(ids.length).toBe(4);

    camera.lookAt(2, 0, 0);
    expect(rideTiles(camera, 4, 900)).toEqual([]);
  });

  it.each([
    { width: 1450, height: 878, budget: 9 },
    { width: 585, height: 1266, budget: 4 },
  ])("covers foreground and horizon together within $budget Ride slots", ({ width, height, budget }) => {
    // From low orbit above 90° W, look north across the equator toward the limb.
    const camera = new PerspectiveCamera(55, width / height, 0.001, 50);
    camera.position.set(0, 0, 1.066);
    camera.lookAt(0, 1, 0.566);

    const ids = rideTiles(camera, budget, height);
    expect(ids[0]).toBe(tileIndex(-90, 9));
    expect(ids).toContain(tileIndex(-89, 4));
    // The camera straddles a tile boundary. Both halves of the distant
    // coastline need coverage even when the phone can only hold four tiles.
    expect(ids).toContain(horizonKey(tileIndex(-89, 14, horizonSpan)));
    expect(ids).toContain(horizonKey(tileIndex(-91, 14, horizonSpan)));
    expect(ids.length).toBeLessThanOrEqual(budget);

    // Looking straight down, the native grid covers the entire view.
    camera.lookAt(0, 0, 0);
    const down = rideTiles(camera, budget, height);
    expect(down).toHaveLength(4);
    expect(down.some(isHorizonTile)).toBe(false);
  });

  it("covers a wide Down view when six native tiles compete for four slots", () => {
    const camera = new PerspectiveCamera(64, 2175 / 1266, 0.001, 50);
    camera.position.set(...normal({ lon: 72, lat: 40 })).multiplyScalar(1.077);
    camera.lookAt(0, 0, 0);

    const native = rideTiles(camera, 9, 1266);
    expect(native).toHaveLength(6);
    expect(native.some(isHorizonTile)).toBe(false);

    const compact = rideTiles(camera, 4, 1266);
    expect(compact).toHaveLength(4);
    expect(compact[0]).toBe(tileIndex(72, 40));

    const images = compact.map((key) => tileAddress(key, 1));

    for (const tile of native) {
      expect(images.some(({ id, span }) => tilesOverlap(tile, 1, id, span))).toBe(true);
    }
  });

  it.each([720, 820, 1230, 1640])(
    "keeps detail through the desktop zoom steps at %i render pixels tall",
    (viewportHeight) => {
      const camera = globeCamera(-93, 29, 2.146, 1380 / 820);
      const view = { singleGrid: true, budget: 9, viewportHeight };

      // The second zoom step spans North America. The native tiles alone
      // would be too dense to display on a standard laptop screen.
      const overview = selectTiles(camera, view);
      expect(overview.span).toBe(8);
      expect(overview.ids.toSorted((a, b) => a - b)).toEqual([0, 1, 2, 6, 7, 8]);

      for (const [radius, expectedSpan] of [
        [1.674, 4],
        [1.306, 2],
        [1.032, 1],
      ] as const) {
        camera.position.setLength(radius);
        const { span, ids } = selectTiles(camera, view);

        expect(span).toBe(expectedSpan);
        expect(ids).toContain(tileIndex(-93, 29, span));
        expect(ids.length).toBeLessThanOrEqual(view.budget);
      }
    },
  );

  it("covers both edges of the Gulf of Mexico at one level and returns to full detail on zoom", () => {
    const camera = globeCamera(-93, 29, 1.306);
    const view = { singleGrid: true, budget: 9, viewportHeight: 878 };
    const { span, ids } = selectTiles(camera, view);

    // The viewport crosses five columns and three rows at native resolution.
    expect(span).toBe(2);
    expect(ids[0]).toBe(tileIndex(-93, 29, span));
    expect(ids.toSorted((a, b) => a - b)).toEqual([76, 77, 78, 100, 101, 102]);

    camera.position.setLength(1.08);
    const close = selectTiles(camera, view);
    expect(close.span).toBe(1);
    expect(close.ids).toContain(tileIndex(-93, 29));
    expect(close.ids.length).toBeLessThanOrEqual(view.budget);
  });

  it("includes the top and bottom of a portrait globe within four slots", () => {
    const camera = globeCamera(-89, 29, 1.469, 390 / 844);
    const { span, ids } = selectTiles(camera, { singleGrid: true, budget: 4, viewportHeight: 1266 });
    expect(span).toBe(2);
    expect(ids.toSorted((a, b) => a - b)).toEqual([77, 78, 101, 102]);
  });

  it("keeps both sides of the date line on the same grid", () => {
    const camera = globeCamera(179, -39, 1.306);
    const { span, ids } = selectTiles(camera, { singleGrid: true, budget: 9, viewportHeight: 878 });
    expect(ids).toContain(tileIndex(179, -39, span));
    expect(ids).toContain(tileIndex(-179, -39, span));
    expect(ids.length).toBeLessThanOrEqual(9);
  });

  it("only downloads detail that the screen can resolve at the current altitude", () => {
    const camera = new PerspectiveCamera(64, 0.46, 0.001, 50);
    camera.position.set(0, 0, 1.44);

    expect(rideTiles(camera, 4, 420)).toEqual([]);
    expect(rideTiles(camera, 4, 1266)).toHaveLength(4);
    expect(rideTiles(camera, 0, 1266)).toEqual([]);

    camera.position.z = 4.1;
    expect(rideTiles(camera, 9, 2160)).toEqual([]);

    camera.position.z = 1.066;
    expect(rideTiles(camera, 4, 420).length).toBeGreaterThan(0);
  });
});

describe("Terrain cache", () => {
  const camera = new PerspectiveCamera(55, 2, 0.001, 50);
  const redraw = vi.fn();
  const frame = { singleGrid: false, budget: 4, viewportHeight: 900, reducedMotion: false, now: 0 };
  let tiles: TerrainCache;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("window", { setTimeout });

    const context = {
      drawImage: vi.fn(),
      getImageData: () => ({ data: new Uint8ClampedArray([128, 0, 0, 255]) }),
    };

    vi.stubGlobal("document", { createElement: vi.fn(() => ({ getContext: () => context })) });

    camera.position.set(1.4, 0.06, -0.08);
    camera.lookAt(0, 0, 0);
    redraw.mockClear();
    tiles = createTerrainCache(redraw);
  });

  afterEach(() => tiles.dispose());

  it("waits for the camera to settle, limits concurrent requests and drops late tiles after zooming out", async () => {
    const pending: Array<() => void> = [];
    const load = vi.spyOn(ImageLoader.prototype, "loadAsync").mockImplementation(
      () =>
        new Promise((resolve) => {
          pending.push(() => resolve({} as HTMLImageElement));
        }),
    );

    tiles.update(camera, frame);
    await vi.advanceTimersByTimeAsync(239);
    expect(load).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    expect(load).toHaveBeenCalledTimes(2);
    expect(load.mock.calls[0]![0]).toMatch(/^\/textures\/surface\/\d+\.webp$/);
    expect(tiles.uniforms.tiles.value.image.depth).toBe(4);

    pending[0]!();
    await vi.advanceTimersByTimeAsync(0);
    expect(load).toHaveBeenCalledTimes(3);
    expect(tiles.update(camera, { ...frame, now: 240, reducedMotion: true })).toMatch(/High detail/);
    expect(tiles.uniforms.tileSlots.value[0]!.x).toBe(selectTiles(camera, frame).ids[0]);
    expect(redraw).toHaveBeenCalledOnce();

    camera.position.set(3, 0, 0);
    expect(tiles.update(camera, { ...frame, budget: 0, now: 300 })).toBe("");
    pending[1]!();
    pending[2]!();
    await vi.advanceTimersByTimeAsync(500);
    expect(redraw).toHaveBeenCalledOnce();
    expect(load).toHaveBeenCalledTimes(3);
    expect(tiles.uniforms.tileSlots.value.every((entry) => entry.x === -1)).toBe(true);
  });

  it("discards old imagery and late downloads when Earth and Atlas use the same tile IDs", async () => {
    const arrivals: Array<() => void> = [];
    const load = vi
      .spyOn(ImageLoader.prototype, "loadAsync")
      .mockImplementation(() => new Promise((resolve) => arrivals.push(() => resolve({} as HTMLImageElement))));

    tiles.update(camera, frame);
    await vi.advanceTimersByTimeAsync(240);
    arrivals[0]!();
    await vi.advanceTimersByTimeAsync(0);
    expect(redraw).toHaveBeenCalledOnce();

    tiles.setSource("Atlas");
    expect(tiles.uniforms.hasLocalTiles.value).toBe(false);
    tiles.update(camera, frame);
    arrivals[1]!();
    arrivals[2]!();
    await vi.advanceTimersByTimeAsync(240);
    expect(redraw).toHaveBeenCalledOnce();
    expect(tiles.uniforms.tileSlots.value.every((entry) => entry.x === -1)).toBe(true);
    expect(load.mock.calls[3]![0]).toMatch(/^\/textures\/atlas\/1\//);

    arrivals[3]!();
    await vi.advanceTimersByTimeAsync(0);
    expect(redraw).toHaveBeenCalledTimes(2);
    tiles.setSource("Earth");
    expect(tiles.uniforms.tileSlots.value.every((entry) => entry.x === -1)).toBe(true);
  });

  it("keeps horizon imagery available if native Ride tiles fail and clears it on returning to Globe", async () => {
    const load = vi.spyOn(ImageLoader.prototype, "loadAsync").mockImplementation(async (url) => {
      if (!url.includes("/surface/2/")) throw new Error("offline");
      return {} as HTMLImageElement;
    });

    camera.position.set(0, 0, 1.066);
    camera.lookAt(0, 1, 0.566);
    tiles.update(camera, frame);
    await vi.advanceTimersByTimeAsync(240);

    expect(load).toHaveBeenCalledWith(tileURL(tileIndex(-89, 15, horizonSpan), horizonSpan));
    expect(tiles.update(camera, { ...frame, reducedMotion: true })).toContain("21,600 × 10,800");
    expect(tiles.uniforms.horizonSpan.value).toBe(horizonSpan);

    camera.position.setLength(1.306);
    camera.lookAt(0, 0, 0);
    tiles.update(camera, { ...frame, singleGrid: true });
    expect(tiles.uniforms.horizonSpan.value).toBe(0);
    expect(tiles.uniforms.previousGridSize.value.x).toBe(0);
  });

  it("reprioritizes the same tiles without restarting the settle timer", async () => {
    const load = vi.spyOn(ImageLoader.prototype, "loadAsync").mockResolvedValue({} as HTMLImageElement);
    const createCanvas = document.createElement;

    // Cross 90° W while all four tiles stay in view.
    camera.position.set(0.000001, 0, 1.066);
    camera.lookAt(0, 0, 0);
    tiles.update(camera, frame);
    await vi.advanceTimersByTimeAsync(200);

    camera.position.x = -0.000001;
    camera.lookAt(0, 0, 0);
    tiles.update(camera, { ...frame, now: 200 });

    expect(createCanvas).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(40);
    expect(load).toHaveBeenCalledTimes(4);
    expect(load).toHaveBeenNthCalledWith(1, tileURL(tileIndex(-90.001, 0), 1));
    expect(createCanvas).toHaveBeenCalledOnce();
  });

  it("starts the fade on the first visible frame, even after a long drag, and respects reduced motion", async () => {
    vi.spyOn(ImageLoader.prototype, "loadAsync").mockResolvedValue({} as HTMLImageElement);
    tiles.update(camera, frame);
    await vi.advanceTimersByTimeAsync(240);

    const layer = tiles.uniforms.tileSlots.value[0]!;
    const now = performance.now() + 1000;
    tiles.update(camera, { ...frame, now });
    expect(layer.y).toBe(0);
    redraw.mockClear();

    // Navigation keeps animating the existing selection without picking new tiles.
    tiles.updateFades(now + imageryFadeMs / 2, false);
    expect(layer.y).toBeCloseTo(0.5);
    expect(redraw).toHaveBeenCalledOnce();

    tiles.update(camera, { ...frame, now: now + imageryFadeMs / 2, reducedMotion: true });
    expect(layer.y).toBe(1);
    expect(redraw).toHaveBeenCalledOnce();
  });

  it("resizes the cache when changing quality and releases it when detail is disabled", async () => {
    const load = vi.spyOn(ImageLoader.prototype, "loadAsync").mockResolvedValue({} as HTMLImageElement);
    tiles.update(camera, { ...frame, budget: 16 });
    expect(tiles.uniforms.tiles.value.image.depth).toBe(16);
    expect(tiles.uniforms.tileCapacity.value).toBe(16);
    tiles.update(camera, { ...frame, budget: 9 });
    expect(tiles.uniforms.tiles.value.image.depth).toBe(9);

    tiles.update(camera, frame);
    await vi.advanceTimersByTimeAsync(240);
    expect(load).toHaveBeenCalledTimes(4);
    expect(tiles.uniforms.tiles.value.image.depth).toBe(4);
    expect(tiles.uniforms.tileCapacity.value).toBe(4);
    expect(tiles.uniforms.hasLocalTiles.value).toBe(true);

    tiles.update(camera, { ...frame, budget: 0 });
    expect(tiles.uniforms.hasLocalTiles.value).toBe(false);
    expect(tiles.uniforms.tiles.value.image.width).toBe(1);
  });

  function sharedViews() {
    // Both cameras see the same pair of overviews on either side of 90° W.
    const ride = new PerspectiveCamera(55, 1450 / 878, 0.001, 50);
    ride.position.set(0, 0, 1.066);
    ride.lookAt(0, 1, 0.566);

    const globe = new PerspectiveCamera(42, 1450 / 878, 0.001, 50);
    globe.position.set(...normal({ lon: -89, lat: 10 })).multiplyScalar(1.306);
    globe.lookAt(0, 0, 0);

    const view = { ...frame, viewportHeight: 878, reducedMotion: true };
    const id = tileIndex(-89, 14, horizonSpan);

    return { ride, globe, view, globeView: { ...view, singleGrid: true }, id, url: tileURL(id, horizonSpan) };
  }

  it("keeps native detail and skips the horizon shader when overviews fail", async () => {
    const { ride, view } = sharedViews();

    vi.spyOn(ImageLoader.prototype, "loadAsync").mockImplementation(async (path) => {
      if (path.includes("/surface/2/")) throw new Error("offline");
      return {} as HTMLImageElement;
    });

    tiles.update(ride, view);
    expect(tiles.uniforms.horizonSpan.value).toBe(0);

    await vi.advanceTimersByTimeAsync(240);
    expect(tiles.update(ride, view)).toContain("43,200 × 21,600");
    expect(tiles.uniforms.horizonSpan.value).toBe(0);
  });

  it("reuses the same texture layer when an overview moves between Globe and Ride", async () => {
    const { ride, globe, view, globeView, id, url } = sharedViews();
    const load = vi.spyOn(ImageLoader.prototype, "loadAsync").mockResolvedValue({} as HTMLImageElement);
    const { tileSlots, tiles: texture } = tiles.uniforms;

    tiles.update(globe, globeView);
    await vi.advanceTimersByTimeAsync(240);
    tiles.update(globe, globeView);
    const slot = tileSlots.value.find((entry) => entry.x === id)!;
    expect(slot.y).toBe(1);
    const version = texture.value.version;

    tiles.update(ride, view);
    expect(slot.toArray()).toEqual([horizonKey(id), 1]);
    expect(texture.value.version).toBe(version);

    await vi.advanceTimersByTimeAsync(240);
    tiles.update(ride, view);
    tiles.update(globe, globeView);
    expect(slot.toArray()).toEqual([id, 1]);
    await vi.advanceTimersByTimeAsync(240);
    expect(load.mock.calls.filter(([path]) => path === url)).toHaveLength(1);
  });

  it("uses an in-flight Globe image for the same part of the Ride horizon", async () => {
    const { ride, globe, view, globeView, id, url } = sharedViews();
    const pending = Promise.withResolvers<HTMLImageElement>();
    const image = {} as HTMLImageElement;
    const load = vi.spyOn(ImageLoader.prototype, "loadAsync").mockImplementation(async (path) => {
      return path === url ? pending.promise : image;
    });

    tiles.update(globe, globeView);
    await vi.advanceTimersByTimeAsync(240);
    expect(load).toHaveBeenCalledWith(url);

    tiles.update(ride, view);
    pending.resolve(image);
    await vi.advanceTimersByTimeAsync(0);
    expect(tiles.uniforms.tileSlots.value.some((slot) => slot.x === horizonKey(id))).toBe(true);

    await vi.advanceTimersByTimeAsync(240);
    expect(load.mock.calls.filter(([path]) => path === url)).toHaveLength(1);
  });

  it("reuses the texture but discards a late image with the same ID from another level", async () => {
    const globe = new PerspectiveCamera(42, 1450 / 878, 0.001, 50);
    const view = { ...frame, singleGrid: true, budget: 9, viewportHeight: 878 };
    const image = {} as HTMLImageElement;
    const overview = Promise.withResolvers<HTMLImageElement>();
    const load = vi
      .spyOn(ImageLoader.prototype, "loadAsync")
      .mockReturnValueOnce(overview.promise)
      .mockResolvedValue(image);

    globe.position.set(...normal({ lon: -93, lat: 29 })).multiplyScalar(1.306);
    globe.lookAt(0, 0, 0);
    tiles.update(globe, view);
    await vi.advanceTimersByTimeAsync(240);
    expect(load).toHaveBeenCalledWith("/textures/surface/2/101.webp");
    expect(tiles.uniforms.tileGridSize.value.toArray()).toEqual([24, 12]);
    const texture = tiles.uniforms.tiles.value;

    // Zoom in to the Arctic, where the native grid also uses tile 101.
    globe.position.set(...normal({ lon: -138.75, lat: 71.25 })).multiplyScalar(1.04);
    globe.lookAt(0, 0, 0);
    tiles.update(globe, view);
    expect(tiles.uniforms.tiles.value).toBe(texture);
    expect(tiles.uniforms.tileGridSize.value.toArray()).toEqual([48, 24]);
    expect(tiles.uniforms.tileSlots.value.every((entry) => entry.x === -1)).toBe(true);

    // The new request must be able to start while the old one is pending.
    await vi.advanceTimersByTimeAsync(240);
    expect(load).toHaveBeenCalledWith("/textures/surface/101.webp");
    expect(tiles.uniforms.tileSlots.value.some((entry) => entry.x === 101)).toBe(true);

    const version = texture.version;
    overview.resolve(image);
    await vi.advanceTimersByTimeAsync(0);
    expect(texture.version).toBe(version);
  });

  it("keeps the overview during a zoom, reuses it on reversal and retires it after the fade", async () => {
    const globe = new PerspectiveCamera(42, 1450 / 878, 0.001, 50);
    globe.position.set(...normal({ lon: -93, lat: 29 })).multiplyScalar(1.306);
    globe.lookAt(0, 0, 0);

    const view = { ...frame, singleGrid: true, budget: 9, viewportHeight: 878 };
    const load = vi.spyOn(ImageLoader.prototype, "loadAsync").mockResolvedValue({} as HTMLImageElement);
    const { tileSlots, previousSlots, previousGridSize } = tiles.uniforms;

    tiles.update(globe, view);
    await vi.advanceTimersByTimeAsync(240);
    tiles.update(globe, { ...view, reducedMotion: true });
    const overview = tileSlots.value.map((slot) => slot.toArray());
    const texture = tiles.uniforms.tiles.value;
    load.mockClear();

    globe.position.setLength(1.032);
    tiles.update(globe, view);
    expect(previousGridSize.value.toArray()).toEqual([24, 12]);
    expect(previousSlots.value.map((slot) => slot.toArray())).toEqual(overview);
    expect(tileSlots.value.every((slot) => slot.x === -1)).toBe(true);

    globe.position.setLength(1.306);
    tiles.update(globe, view);
    await vi.advanceTimersByTimeAsync(240);
    expect(load).not.toHaveBeenCalled();
    expect(tileSlots.value.map((slot) => slot.toArray())).toEqual(overview);

    globe.position.setLength(1.032);
    tiles.update(globe, view);
    await vi.advanceTimersByTimeAsync(240);
    const now = performance.now();
    tiles.update(globe, { ...view, now });
    tiles.update(globe, { ...view, now: now + imageryFadeMs / 2 });
    expect(previousSlots.value.some((slot) => slot.x === 101)).toBe(true);
    expect(tileSlots.value.some((slot) => slot.y === 0.5)).toBe(true);

    tiles.update(globe, { ...view, now: now + imageryFadeMs });
    expect(previousGridSize.value.x).toBe(0);
    expect(previousSlots.value.every((slot) => slot.x === -1)).toBe(true);
    expect(tiles.uniforms.tiles.value).toBe(texture);
  });

  it("reports the retained overview when detail downloads fail during a zoom", async () => {
    const globe = new PerspectiveCamera(42, 1450 / 878, 0.001, 50);
    globe.position.set(...normal({ lon: -93, lat: 29 })).multiplyScalar(1.306);
    globe.lookAt(0, 0, 0);

    const view = { ...frame, singleGrid: true, budget: 9, viewportHeight: 878, reducedMotion: true };
    const load = vi.spyOn(ImageLoader.prototype, "loadAsync").mockResolvedValue({} as HTMLImageElement);
    tiles.update(globe, view);
    await vi.advanceTimersByTimeAsync(240);
    tiles.update(globe, view);

    load.mockRejectedValue(new Error("offline"));
    globe.position.setLength(1.032);
    tiles.update(globe, view);
    await vi.advanceTimersByTimeAsync(240);
    expect(tiles.update(globe, view)).toMatch(/previous zoom level/);
  });

  it("keeps the global map available without a request loop when local tiles fail", async () => {
    const load = vi.spyOn(ImageLoader.prototype, "loadAsync").mockRejectedValue(new Error("offline"));

    tiles.update(camera, { ...frame, budget: 2 });
    await vi.advanceTimersByTimeAsync(500);
    expect(tiles.update(camera, { ...frame, budget: 2, now: 500 })).toMatch(/global map/);
    await vi.advanceTimersByTimeAsync(1000);
    expect(load).toHaveBeenCalledTimes(2);
  });
});

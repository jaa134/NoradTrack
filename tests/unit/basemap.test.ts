import { readFileSync } from "node:fs";
import TileLayer from "ol/layer/Tile.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { daylightWebP, loadDaylightTile } from "../../app/rendering/basemap/daylight";
import { createMapTileGrid, mapExtent, mapTileURL } from "../../app/rendering/basemap/grid";
import { createBasemap } from "../../app/rendering/basemap/layers";
import { imageryFadeMs } from "../../app/rendering/terrain/fade";
import { tileGrid, tileIndex, tileSpans } from "../../app/rendering/terrain/grid";
import { tileURL } from "../../app/rendering/texturePaths";

describe("Basemap tile grid", () => {
  it.each([1, 1.25, 1.5, 2])("matches Globe tile IDs at pixel ratio %s", (pixelRatio) => {
    const grid = createMapTileGrid(pixelRatio);

    for (const [zoom, span] of [...tileSpans].reverse().entries()) {
      const range = grid.getFullTileRange(zoom)!;
      expect(range.getWidth()).toBe(tileGrid.columns / span);
      expect(range.getHeight()).toBe(tileGrid.rows / span);

      for (const [lon, lat] of [
        [-179.99, 89.99],
        [179.99, -89.99],
        [-117.7, 33.6],
        [179.9, -39],
      ] as const) {
        const [, column, row] = grid.getTileCoordForCoordAndZ([lon, lat], zoom);
        expect(mapTileURL(zoom, column!, row!)).toBe(tileURL(tileIndex(lon, lat, span), span));
      }
    }
  });

  it("selects finer imagery on dense screens without moving geographic boundaries", () => {
    const standard = createMapTileGrid(1);
    const dense = createMapTileGrid(2);
    const resolution = 360 / 9600;

    expect(dense.getZForResolution(resolution)).toBe(standard.getZForResolution(resolution) + 1);
    expect(dense.getExtent()).toEqual(mapExtent);
    expect(dense.getTileCoordExtent([3, 0, 0])).toEqual([-180, 82.5, -172.5, 90]);
    expect(standard.getTileCoordExtent([3, 47, 23])).toEqual([172.5, -90, 180, -82.5]);
  });
});

describe("Satellite daylight tiles", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("starts Satellite tiles earlier on desktop while keeping the compact threshold", () => {
    const resolution = 360 / 3440;

    for (const compact of [false, true]) {
      const map = createBasemap({ pixelRatio: 1, compact, reducedMotion: false });
      const detail = map.layers.find((layer) => layer instanceof TileLayer)!;
      expect(resolution < detail.getMaxResolution()).toBe(!compact);
      map.dispose();
    }
  });

  it.each([true, false])("fades in Map imagery unless reduced motion is enabled (%s)", (reducedMotion) => {
    const map = createBasemap({ pixelRatio: 1, compact: true, reducedMotion });
    const detail = map.layers.find((layer) => layer instanceof TileLayer)!;
    const tile = detail.getSource()!.getTile(0, 0, 0, 1)!;
    const start = 1000;

    const initial = tile.getAlpha("map", start);
    const halfway = tile.getAlpha("map", start + imageryFadeMs / 2);

    if (reducedMotion) expect(initial).toBe(1);
    else {
      expect(halfway).toBeGreaterThan(initial);
      expect(halfway).toBeLessThan(1);
    }

    expect(tile.getAlpha("map", start + imageryFadeMs)).toBe(1);
    map.dispose();
  });

  // Unmasked ocean, city lights and an overview with an odd-length alpha chunk.
  it.each(["0", "344", "2/108"])("preserves the compressed color data in %s.webp", async (tile) => {
    const original = readFileSync(`public/textures/surface/${tile}.webp`);
    const daylight = daylightWebP(Uint8Array.from(original).buffer);
    const result = Buffer.from(await daylight.arrayBuffer());

    expect(result.toString("ascii", 0, 4)).toBe("RIFF");
    expect(result.readUInt32LE(4)).toBe(result.length - 8);
    expect(result.toString("ascii", 8, 16)).toBe("WEBPVP8 ");
    expect(result.subarray(12).equals(original.subarray(original.indexOf("VP8 ")))).toBe(true);
  });

  it("rejects a truncated color chunk so the global image stays visible", () => {
    const bytes = readFileSync("public/textures/surface/0.webp");
    const truncated = Uint8Array.from(bytes.subarray(0, -1));
    expect(() => daylightWebP(truncated.buffer)).toThrow(/color data/);
  });

  it.each(["during", "after"])("closes a bitmap evicted %s decoding", async (when) => {
    const controller = new AbortController();
    const close = vi.fn();
    const bytes = readFileSync("public/textures/surface/0.webp");
    vi.stubGlobal("fetch", async () => new Response(bytes));

    vi.stubGlobal("createImageBitmap", async () => {
      if (when === "during") controller.abort();
      return { close };
    });

    const tile = loadDaylightTile(3, 0, 0, { signal: controller.signal });

    if (when === "during") {
      await expect(tile).rejects.toMatchObject({ name: "AbortError" });
    } else {
      await tile;
      expect(close).not.toHaveBeenCalled();
      controller.abort();
    }

    expect(close).toHaveBeenCalledOnce();
  });
});

it("keeps a late atlas error from covering Satellite and falls back on return", () => {
  const map = createBasemap({ pixelRatio: 2, compact: true, reducedMotion: true });
  const [atlas, fallback, earth, detail] = map.layers;
  const visible = () => map.layers.filter((layer) => layer.getVisible());

  map.setStyle("Dark", false);
  expect(visible()).toEqual([atlas]);

  map.setStyle("Satellite", false);
  atlas!.getSource()!.dispatchEvent("featuresloaderror");
  expect(visible()).toEqual([earth, detail]);

  map.setStyle("Satellite", true);
  expect(visible()).toEqual([earth]);

  map.setStyle("Light", false);
  expect(visible()).toEqual([fallback]);
  map.dispose();
});

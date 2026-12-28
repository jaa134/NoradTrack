import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { imageryFadeMs } from "../../app/rendering/terrain/fade";
import { horizonKey, tileGrid } from "../../app/rendering/terrain/grid";
import { createTileLayers } from "../../app/rendering/terrain/layers";

describe("Terrain texture layers", () => {
  const image = {} as HTMLImageElement;
  let layers: ReturnType<typeof createTileLayers>;

  beforeEach(() => {
    const context = {
      drawImage: vi.fn(),
      getImageData: () => ({ data: new Uint8ClampedArray([128, 0, 0, 255]) }),
    };

    vi.stubGlobal("document", { createElement: () => ({ getContext: () => context }) });
    layers = createTileLayers();
  });

  afterEach(() => {
    layers.dispose();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("reserves slots without allocating or uploading a blank array", () => {
    layers.configure(16, 4, [3]);
    const { tiles, hasLocalTiles } = layers.uniforms;
    expect(tiles.value.version).toBe(0);
    expect(tiles.value.image.data).toBeNull();
    expect(hasLocalTiles.value).toBe(false);

    layers.upload(image, 3, [3]);
    expect(tiles.value.version).toBe(1);
    expect(tiles.value.layerUpdates).toEqual(new Set([0]));
    expect(hasLocalTiles.value).toBe(true);
  });

  it.each([0, imageryFadeMs / 2])("continues a shared fade from Globe to Ride and back at %i ms", (elapsed) => {
    const key = horizonKey(3);
    layers.configure(4, 2, [3]);
    layers.upload(image, 3, [3]);
    layers.fadeIn(0, false, [3]);
    layers.fadeIn(elapsed, false, [3]);
    const { tileSlots, tiles } = layers.uniforms;
    const slot = tileSlots.value[0]!;
    const version = tiles.value.version;
    const opacity = slot.y;

    layers.configure(4, 1, [key]);
    expect(slot.toArray()).toEqual([key, opacity]);
    layers.fadeIn(imageryFadeMs / 2, false, [key]);
    expect(slot.y).toBeCloseTo(0.5);

    layers.configure(4, 2, [3]);
    expect(slot.toArray()).toEqual([3, 0.5]);
    layers.fadeIn(imageryFadeMs, false, [3]);
    expect(slot.y).toBe(1);
    expect(tiles.value.version).toBe(version);
  });

  it("retires temporary copies when the only missing tile is outside their coverage", () => {
    const { previousTiles, tiles } = layers.uniforms;
    layers.configure(1, 2, [0]);
    layers.upload(image, 0, [0]);
    layers.fadeIn(0, true, [0]);
    layers.configure(1, 1, [0]);
    layers.upload(image, 0, [0]);
    layers.fadeIn(0, false, [0]);
    expect(previousTiles.value).not.toBe(tiles.value);

    layers.configure(1, 1, [1]);
    layers.fadeIn(imageryFadeMs, false, [1]);
    expect(layers.hasFallback(1)).toBe(true);

    layers.configure(1, 1, [2]);
    layers.fadeIn(imageryFadeMs, false, [2]);
    expect(previousTiles.value).toBe(tiles.value);
    expect(layers.uniforms.previousGridSize.value.x).toBe(0);
  });

  it("finishes a fading overview while waiting for a missing child tile", () => {
    layers.configure(2, 2, [0]);
    layers.upload(image, 0, [0]);
    layers.fadeIn(0, false, [0]);
    layers.fadeIn(imageryFadeMs / 2, false, [0]);

    layers.configure(2, 1, [0]);
    const overview = layers.uniforms.previousSlots.value[0]!;
    expect(overview.y).toBeCloseTo(0.5);
    expect(layers.fadeIn(imageryFadeMs / 2, false, [0])).toBe(true);
    expect(layers.fadeIn(imageryFadeMs, false, [0])).toBe(false);
    expect(overview.y).toBe(1);
    expect(layers.hasFallback(0)).toBe(true);
  });

  it("restores the last visible grid when a zoom skips an unloaded level and reverses", () => {
    layers.configure(2, 4);
    layers.upload(image, 0, [0]);
    layers.fadeIn(0, true, [0]);
    const texture = layers.uniforms.tiles.value;
    const version = texture.version;

    layers.configure(2, 2);
    layers.configure(2, 1);
    expect(layers.hasFallback(0)).toBe(true);
    expect(layers.hasFallback(4)).toBe(false);
    expect(layers.isLoaded(0)).toBe(false);

    layers.configure(2, 4);
    expect(layers.isLoaded(0)).toBe(true);
    expect(layers.uniforms.previousGridSize.value.x).toBe(0);
    expect(layers.uniforms.tiles.value).toBe(texture);
    expect(texture.version).toBe(version);
  });

  it("keeps a shared parent visible through both fades in a full cache", () => {
    layers.configure(2, 2);
    layers.upload(image, 0, [0, 1]);
    layers.upload(image, 1, [0, 1]);
    layers.fadeIn(0, true, [0, 1]);

    layers.configure(2, 1);
    layers.upload(image, 0, [0, 1]);
    expect(layers.uniforms.previousSlots.value[0]!.x).toBe(0);
    expect(layers.uniforms.tileSlots.value[1]!.x).toBe(0);
    const { previousTiles, tiles: texture, tileSlots } = layers.uniforms;
    expect(previousTiles.value).toBe(texture.value);
    layers.fadeIn(0, false, [0, 1]);

    // The second tile overwrites the only remaining parent in the shared array.
    layers.upload(image, 1, [0, 1]);
    expect(previousTiles.value).not.toBe(texture.value);
    expect(previousTiles.value.image.depth).toBe(1);
    expect(previousTiles.value.image.data![0]).toBe(128);
    const release = vi.spyOn(previousTiles.value, "dispose");

    layers.fadeIn(imageryFadeMs / 2, false, [0, 1]);
    expect(tileSlots.value[1]!.y).toBeCloseTo(0.5);
    expect(tileSlots.value[0]!.y).toBe(0);
    layers.fadeIn(imageryFadeMs, false, [0, 1]);
    expect(tileSlots.value[0]!.y).toBeCloseTo(0.5);
    expect(release).not.toHaveBeenCalled();

    expect(layers.fadeIn(imageryFadeMs * 1.5, false, [0, 1])).toBe(false);
    expect(release).toHaveBeenCalledOnce();
    expect(previousTiles.value).toBe(texture.value);
    expect(layers.uniforms.previousGridSize.value.x).toBe(0);
    expect(texture.value.image.depth).toBe(2);
  });

  it("skips temporary storage for reduced motion and releases it on a quality change", () => {
    const { tiles: texture, previousTiles } = layers.uniforms;
    layers.configure(1, 4);
    layers.upload(image, 0, [0]);
    layers.fadeIn(0, true, [0]);

    layers.configure(1, 2);
    layers.upload(image, 0, [0], true);
    layers.fadeIn(1, true, [0]);
    expect(previousTiles.value).toBe(texture.value);

    layers.configure(1, 1);
    layers.upload(image, 0, [0]);
    expect(previousTiles.value).not.toBe(texture.value);
    const release = vi.spyOn(previousTiles.value, "dispose");
    layers.configure(0, 1);
    expect(release).toHaveBeenCalledOnce();
    expect(previousTiles.value).toBe(texture.value);
  });

  it("saves only displaced parents as the camera pans and restores them on a zoom reversal", () => {
    const { tiles: texture, previousTiles, savedLayers } = layers.uniforms;
    const parents = [0, 1];
    const children = [0, 1, 2];

    layers.configure(4, 2);
    for (const id of parents) layers.upload(image, id, parents);
    layers.fadeIn(0, true, parents);

    // Distinct colors expose a mix-up between the temporary layers and original slots.
    const data = texture.value.image.data as Uint8Array;
    const offset = tileGrid.tileSize ** 2 * 4;
    data[0] = 24;
    data[offset] = 42;

    layers.configure(4, 1, children);
    for (const id of children) layers.upload(image, id, children);
    expect(previousTiles.value.image.depth).toBe(1);
    expect(savedLayers.value[1]).toBe(0);
    expect(data[offset]).toBe(128);

    layers.fadeIn(0, false, children);
    layers.fadeIn(imageryFadeMs / 2, false, children);

    // Panning reveals another tile before the first transition finishes.
    const expanded = [...children, 3];
    layers.configure(4, 1, expanded);
    layers.upload(image, 3, expanded);
    expect(previousTiles.value.image.depth).toBe(2);
    expect(savedLayers.value[0]).toBe(1);
    expect(data[0]).toBe(128);

    layers.configure(4, 2, parents);
    expect(parents.every(layers.isLoaded)).toBe(true);
    expect(data[0]).toBe(24);
    expect(data[offset]).toBe(42);
    expect(savedLayers.value[1]).toBe(-1);
    expect(previousTiles.value).toBe(texture.value);
  });
});

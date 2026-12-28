import * as T from "three";
import { maxTileSlots, tileGrid } from "./grid";

const { tileSize } = tileGrid;
const layerBytes = tileSize * tileSize * 4;

function createTexture(capacity: number) {
  // Three binds its empty array until the first upload. Marking a new
  // texture dirty here would transfer every blank layer to the GPU.
  const size = capacity ? tileSize : 1;
  const texture = new T.DataArrayTexture(null, size, size, capacity || 1);

  texture.magFilter = texture.minFilter = T.LinearFilter;
  return texture;
}

function pixels(texture: T.DataArrayTexture) {
  const { image } = texture;
  image.data ??= new Uint8Array(image.depth * layerBytes);
  return image.data as Uint8Array;
}

function readLayer(texture: T.DataArrayTexture, layer: number) {
  const start = layer * layerBytes;
  return pixels(texture).subarray(start, start + layerBytes);
}

function writeLayer(texture: T.DataArrayTexture, layer: number, data: Uint8Array | Uint8ClampedArray) {
  pixels(texture).set(data, layer * layerBytes);
  texture.addLayerUpdate(layer);
  texture.needsUpdate = true;
}

export function createTileStorage() {
  const tiles = { value: createTexture(0) };
  const previousTiles = { value: tiles.value };
  const savedLayers = new Float32Array(maxTileSlots).fill(-1);
  let saved = 0;

  function release() {
    if (!saved) return;
    previousTiles.value.dispose();
    previousTiles.value = tiles.value;
    savedLayers.fill(-1);
    saved = 0;
  }

  function resize(budget: number) {
    release();
    tiles.value.dispose();
    tiles.value = createTexture(budget);
    previousTiles.value = tiles.value;
  }

  function hasCopy(slot: number) {
    return savedLayers[slot]! >= 0;
  }

  function reserve(remaining: number) {
    if (saved && saved < previousTiles.value.image.depth) return;

    const capacity = Math.min(tiles.value.image.depth, saved + remaining);
    const snapshot = createTexture(capacity);

    // A pan can add replacements while the original ones are still fading.
    if (saved) {
      pixels(snapshot).set(pixels(previousTiles.value));
      for (let i = 0; i < saved; i++) snapshot.addLayerUpdate(i);
      previousTiles.value.dispose();
    }

    previousTiles.value = snapshot;
  }

  function save(slot: number, remaining: number) {
    reserve(remaining);
    writeLayer(previousTiles.value, saved, readLayer(tiles.value, slot));
    savedLayers[slot] = saved;
    saved++;
  }

  function restore(slot: number) {
    if (hasCopy(slot)) writeLayer(tiles.value, slot, readLayer(previousTiles.value, savedLayers[slot]!));
  }

  function dispose() {
    release();
    tiles.value.dispose();
    // A pending image request may still hold the cache after leaving the view.
    tiles.value.image.data = null;
  }

  return {
    uniforms: { tiles, previousTiles, savedLayers: { value: savedLayers } },
    resize,
    hasCopy,
    save,
    restore,
    release,
    upload: (slot: number, data: Uint8ClampedArray) => writeLayer(tiles.value, slot, data),
    dispose,
  };
}

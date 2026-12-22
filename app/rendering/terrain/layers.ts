import * as T from "three";
import { tileBudget, tileGrid, type TileSpan } from "./grid";

const fadeMs = 360;
const { tileSize, columns, rows } = tileGrid;

function createTexture(capacity: number) {
  // Keep a valid sampler bound when local imagery is disabled.
  const size = capacity ? tileSize : 1;
  const layers = capacity || 1;
  const pixels = new Uint8Array(size * size * layers * 4);
  const texture = new T.DataArrayTexture(pixels, size, size, layers);

  texture.magFilter = texture.minFilter = T.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

function createDecoder() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = tileSize;

  // Alpha holds night brightness, so each image must replace every channel.
  const context = canvas.getContext("2d", { willReadFrequently: true })!;
  context.globalCompositeOperation = "copy";
  return context;
}

export function createTileLayers() {
  // Each slot matches one texture layer. The shader reads (tile ID, opacity).
  const slots = Array.from({ length: tileBudget.high }, () => new T.Vector2(-1, 0));
  const loadedAt = new Array<number>(tileBudget.high).fill(0);
  const uniforms = {
    tiles: { value: createTexture(0) },
    tileSlots: { value: slots },
    tileGridSize: { value: new T.Vector2(columns, rows) },
    hasLocalTiles: { value: false },
  };

  let decoder: CanvasRenderingContext2D | undefined;
  let capacity = 0;

  function configure(budget: number, span: TileSpan) {
    if (capacity !== budget) {
      uniforms.tiles.value.dispose();
      uniforms.tiles.value = createTexture(budget);
      capacity = budget;
      if (!capacity) decoder = undefined;
    }

    // IDs restart at zero on each grid. Invalidate the slots even if we
    // can keep the existing texture storage.
    uniforms.tileGridSize.value.set(columns / span, rows / span);
    slots.forEach((slot) => slot.set(-1, 0));
    loadedAt.fill(0);
  }

  function isLoaded(id: number) {
    return slots.some((slot) => slot.x === id);
  }

  function oldestUnusedSlot(wanted: readonly number[]) {
    let oldest = -1;

    for (let i = 0; i < capacity; i++) {
      if (wanted.includes(slots[i]!.x)) continue;
      if (oldest === -1 || loadedAt[i]! < loadedAt[oldest]!) oldest = i;
    }

    return oldest;
  }

  function upload(image: HTMLImageElement, id: number, wanted: readonly number[]) {
    const slot = oldestUnusedSlot(wanted);
    if (slot === -1) return;

    decoder ??= createDecoder();
    decoder.drawImage(image, 0, 0);
    const pixels = decoder.getImageData(0, 0, tileSize, tileSize).data;

    const texture = uniforms.tiles.value;
    const data = texture.image.data as Uint8Array;
    data.set(pixels, slot * pixels.length);
    texture.addLayerUpdate(slot);
    texture.needsUpdate = true;

    slots[slot]!.set(id, 0);
    loadedAt[slot] = performance.now();
  }

  function fadeIn(now: number, reducedMotion: boolean) {
    let animating = false;

    for (let i = 0; i < capacity; i++) {
      const slot = slots[i]!;
      if (slot.x < 0 || slot.y === 1) continue;

      slot.y = reducedMotion ? 1 : T.MathUtils.smoothstep(now - loadedAt[i]!, 0, fadeMs);
      if (slot.y < 1) animating = true;
    }

    return animating;
  }

  function dispose() {
    decoder = undefined;
    uniforms.tiles.value.dispose();
  }

  return {
    uniforms,
    get capacity() {
      return capacity;
    },
    configure,
    isLoaded,
    upload,
    fadeIn,
    dispose,
  };
}

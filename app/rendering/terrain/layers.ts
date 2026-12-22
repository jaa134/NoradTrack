import * as T from "three";
import { horizonSpan, isHorizonTile, tileGrid, type TileSpan } from "./grid";
import { createTileSlots } from "./slots";

const { tileSize } = tileGrid;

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
  const slots = createTileSlots();
  const tiles = { value: createTexture(0) };
  const uniforms = {
    ...slots.uniforms,
    tiles,
    hasLocalTiles: { value: false },
    horizonSpan: { value: 0 },
  };

  let decoder: CanvasRenderingContext2D | undefined;

  function configure(budget: number, span: TileSpan, wanted: readonly number[] = []) {
    if (slots.capacity !== budget) {
      tiles.value.dispose();
      tiles.value = createTexture(budget);
      if (!budget) decoder = undefined;
    }

    slots.configure(budget, span, wanted);
    uniforms.hasLocalTiles.value = wanted.length > 0;

    // Pending or failed overviews must not change how native edges blend.
    const hasHorizon = wanted.some((key) => isHorizonTile(key) && slots.isLoaded(key));
    uniforms.horizonSpan.value = hasHorizon ? horizonSpan : 0;
  }

  function upload(image: HTMLImageElement, id: number, wanted: readonly number[]) {
    const slot = slots.replacementSlot(id, wanted);
    if (slot === -1) return;

    decoder ??= createDecoder();
    decoder.drawImage(image, 0, 0);
    const pixels = decoder.getImageData(0, 0, tileSize, tileSize).data;

    const texture = tiles.value;
    const data = texture.image.data as Uint8Array;
    data.set(pixels, slot * pixels.length);
    texture.addLayerUpdate(slot);
    texture.needsUpdate = true;

    slots.markLoaded(slot, id, performance.now());
    if (isHorizonTile(id)) uniforms.horizonSpan.value = horizonSpan;
  }

  function dispose() {
    decoder = undefined;
    tiles.value.dispose();
  }

  return {
    uniforms,
    get capacity() {
      return slots.capacity;
    },
    configure,
    isLoaded: slots.isLoaded,
    hasFallback: slots.hasFallback,
    upload,
    fadeIn: slots.fadeIn,
    dispose,
  };
}

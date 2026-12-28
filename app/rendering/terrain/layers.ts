import { horizonSpan, isHorizonTile, tileGrid, type TileSpan } from "./grid";
import { createTileSlots } from "./slots";
import { createTileStorage } from "./storage";

const { tileSize } = tileGrid;

function createDecoder() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = tileSize;

  // Alpha holds night brightness, so each image must replace every channel.
  const context = canvas.getContext("2d", { willReadFrequently: true })!;
  context.globalCompositeOperation = "copy";
  return context;
}

export function createTileLayers() {
  const storage = createTileStorage();
  const slots = createTileSlots(storage);
  const uniforms = {
    ...slots.uniforms,
    ...storage.uniforms,
    hasLocalTiles: { value: false },
    horizonSpan: { value: 0 },
  };

  let decoder: CanvasRenderingContext2D | undefined;

  function configure(budget: number, span: TileSpan, wanted: readonly number[] = []) {
    if (slots.capacity !== budget) {
      storage.resize(budget);
      if (!budget) decoder = undefined;
    }

    slots.configure(budget, span, wanted);
    uniforms.hasLocalTiles.value = wanted.some(slots.isLoaded) || wanted.some(slots.hasFallback);

    // Pending or failed overviews must not change how native edges blend.
    const hasHorizon = wanted.some((key) => isHorizonTile(key) && slots.isLoaded(key));
    uniforms.horizonSpan.value = hasHorizon ? horizonSpan : 0;
  }

  function upload(image: HTMLImageElement, id: number, wanted: readonly number[], reducedMotion = false) {
    const slot = slots.replacementSlot(id, wanted);
    if (slot === -1) return;

    decoder ??= createDecoder();
    decoder.drawImage(image, 0, 0);
    const pixels = decoder.getImageData(0, 0, tileSize, tileSize).data;

    slots.markLoaded(slot, id, performance.now(), wanted, reducedMotion);
    storage.upload(slot, pixels);
    uniforms.hasLocalTiles.value = true;

    if (isHorizonTile(id)) uniforms.horizonSpan.value = horizonSpan;
  }

  function dispose() {
    decoder = undefined;
    storage.dispose();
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

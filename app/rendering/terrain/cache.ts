import { ImageLoader, type PerspectiveCamera } from "three";
import { tileURL } from "../texturePaths";
import { tileGrid, type TileSpan } from "./grid";
import { createTileLayers } from "./layers";
import { createTileSelector, type TileView } from "./selection";

const maxDownloads = 2;
const settleMs = 240;

interface TerrainFrame extends TileView {
  now: number;
  reducedMotion: boolean;
}

export type TerrainCache = ReturnType<typeof createTerrainCache>;

function detailLabel(span: TileSpan) {
  const { tileSize, columns, rows } = tileGrid;
  const width = ((columns * tileSize) / span).toLocaleString("en-US");
  const height = ((rows * tileSize) / span).toLocaleString("en-US");
  return `High detail · ${width} × ${height} mosaic`;
}

function sameTiles(a: readonly number[], b: readonly number[]) {
  return a === b || (a.length === b.length && a.every((id, i) => id === b[i]));
}

export function createTerrainCache(requestFrame: () => void) {
  const selectTiles = createTileSelector();
  const layers = createTileLayers();
  const loader = new ImageLoader();

  // Pending requests can span several grids, each with its own tile IDs.
  const pending = new Set<string>();
  const failed = new Set<number>();

  let wanted: readonly number[] = [];
  let span: TileSpan = 1;
  let label = detailLabel(span);
  let settleTimer = 0;
  let disposed = false;

  async function loadTile(id: number, url: string) {
    const requestedSpan = span;
    pending.add(url);

    try {
      const image = await loader.loadAsync(url);

      // A late image can have the right ID but belong to a different grid.
      if (disposed || span !== requestedSpan || !wanted.includes(id)) return;

      layers.upload(image, id, wanted);
      requestFrame();
    } catch {
      // Leave the global map visible and avoid retrying on every frame.
      if (disposed || span !== requestedSpan) return;
      failed.add(id);
      requestFrame();
    } finally {
      pending.delete(url);
      startDownloads();
    }
  }

  function startDownloads() {
    if (disposed || settleTimer) return;

    for (const id of wanted) {
      if (pending.size >= maxDownloads) break;
      if (layers.isLoaded(id) || failed.has(id)) continue;

      const url = tileURL(id, span);
      if (!pending.has(url)) void loadTile(id, url);
    }
  }

  function updateSelection(ids: readonly number[], nextSpan: TileSpan, budget: number) {
    // Wait for a visible tile before allocating storage at a higher quality.
    const capacity = budget === 0 || ids.length > 0 ? budget : layers.capacity;
    const gridChanged = span !== nextSpan;
    const storageChanged = capacity !== layers.capacity;

    // Small camera movements inside the same tiles must not restart the timer.
    if (!storageChanged && !gridChanged && sameTiles(wanted, ids)) return;

    if (gridChanged) {
      span = nextSpan;
      label = detailLabel(span);
      failed.clear();
    }

    if (storageChanged || gridChanged) layers.configure(capacity, span);

    wanted = ids;
    layers.uniforms.hasLocalTiles.value = wanted.length > 0;
    clearTimeout(settleTimer);
    settleTimer = 0;
    if (!wanted.length) return;

    settleTimer = window.setTimeout(() => {
      settleTimer = 0;
      startDownloads();
    }, settleMs);
  }

  function status() {
    if (!wanted.length) return "";
    if (wanted.some(layers.isLoaded)) return label;
    if (!wanted.every((id) => failed.has(id))) return "Loading local imagery…";

    return wanted.some(layers.hasFallback)
      ? "Using the previous zoom level. Local imagery is unavailable."
      : "Using the global map. Local imagery is unavailable.";
  }

  function update(camera: PerspectiveCamera, frame: TerrainFrame) {
    const selection = selectTiles(camera, frame);
    updateSelection(selection.ids, selection.span, frame.budget);

    if (layers.fadeIn(frame.now, frame.reducedMotion, wanted)) requestFrame();
    return status();
  }

  function dispose() {
    disposed = true;
    clearTimeout(settleTimer);
    layers.dispose();
  }

  return { uniforms: layers.uniforms, update, dispose };
}

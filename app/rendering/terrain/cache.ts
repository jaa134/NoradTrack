import { ImageLoader, type PerspectiveCamera } from "three";
import { tileURL, type TileSource } from "../texturePaths";
import { horizonSpan, isHorizonTile, keyOnGrid, tileAddress, tileGrid, type TileSpan } from "./grid";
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

const horizonLabel = detailLabel(horizonSpan);

function sameTiles(a: readonly number[], b: readonly number[]) {
  return a === b || (a.length === b.length && a.every((id) => b.includes(id)));
}

export function createTerrainCache(requestFrame: () => void) {
  const selectTiles = createTileSelector();
  const layers = createTileLayers();
  const loader = new ImageLoader();

  // Pending requests can span several grids, each with its own tile IDs.
  const pending = new Set<string>();
  const failed = new Set<number>();

  let source: TileSource = "Earth";
  let wanted: readonly number[] = [];
  let span: TileSpan = 1;
  let label = detailLabel(span);
  let settleTimer = 0;
  let reducedMotion = false;
  let disposed = false;

  function currentKey(key: number, requestedSpan: TileSpan, requestedSource: TileSource) {
    if (disposed || requestedSource !== source) return;

    const current = keyOnGrid(key, requestedSpan, span);
    return current !== undefined && wanted.includes(current) ? current : undefined;
  }

  async function loadTile(key: number, url: string) {
    const requestedSpan = span;
    const requestedSource = source;
    pending.add(url);

    try {
      const image = await loader.loadAsync(url);
      const id = currentKey(key, requestedSpan, requestedSource);
      if (id === undefined) return;

      layers.upload(image, id, wanted, reducedMotion);
      requestFrame();
    } catch {
      // Leave the global map visible and avoid retrying on every frame.
      const id = currentKey(key, requestedSpan, requestedSource);
      if (id === undefined) return;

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

      const address = tileAddress(id, span);
      const url = tileURL(address.id, address.span, source);
      if (!pending.has(url)) void loadTile(id, url);
    }
  }

  function updateSelection(ids: readonly number[], nextSpan: TileSpan, budget: number) {
    // Wait for a visible tile before allocating storage at a higher quality.
    const capacity = budget === 0 || ids.length > 0 ? budget : layers.capacity;
    const gridChanged = span !== nextSpan;
    const storageChanged = capacity !== layers.capacity;

    // A moving camera can reorder priorities without changing coverage.
    // Keep the latest order without restarting the download timer.
    if (!storageChanged && !gridChanged && sameTiles(wanted, ids)) {
      wanted = ids;
      return;
    }

    if (gridChanged) {
      span = nextSpan;
      label = detailLabel(span);
      failed.clear();
    }

    wanted = ids;
    layers.configure(capacity, span, wanted);

    clearTimeout(settleTimer);
    settleTimer = 0;
    if (wanted.every(layers.isLoaded)) return;

    settleTimer = window.setTimeout(() => {
      settleTimer = 0;
      startDownloads();
    }, settleMs);
  }

  function setSource(next: TileSource) {
    if (source === next) return;

    // The same tile ID holds different data in each style. Drop both zoom
    // levels before drawing, including during an animated camera move.
    source = next;
    failed.clear();
    updateSelection([], 1, 0);
  }

  function status() {
    if (!wanted.length) return "";
    if (wanted.some((id) => !isHorizonTile(id) && layers.isLoaded(id))) return label;
    if (layers.uniforms.horizonSpan.value) return horizonLabel;
    if (!wanted.every((id) => failed.has(id))) return "Loading local imagery…";

    return wanted.some(layers.hasFallback)
      ? "Using the previous zoom level. Local imagery is unavailable."
      : "Using the global map. Local imagery is unavailable.";
  }

  function updateFades(now: number, reduce: boolean) {
    reducedMotion = reduce;
    if (layers.fadeIn(now, reducedMotion, wanted)) requestFrame();
  }

  function update(camera: PerspectiveCamera, frame: TerrainFrame) {
    const selection = selectTiles(camera, frame);
    updateSelection(selection.ids, selection.span, frame.budget);
    updateFades(frame.now, frame.reducedMotion);
    return status();
  }

  function dispose() {
    disposed = true;
    clearTimeout(settleTimer);
    layers.dispose();
  }

  return { uniforms: layers.uniforms, setSource, update, updateFades, dispose };
}

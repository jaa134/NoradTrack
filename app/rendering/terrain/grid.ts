import * as T from "three";

// The CPU selection and surface shader must agree on the mosaic and cutoff.
export const tileGrid = {
  columns: 48,
  rows: 24,
  tileSize: 900,
  fadeStartTexelsPerPixel: 2,
  maxTexelsPerPixel: 7,
  horizonAnisotropy: 4,
} as const;

const tileBudget = { compact: 4, high: 9, wide: 16 } as const;
export const maxTileSlots = tileBudget.wide;

// Use the layout width so temporary render scale changes never clear the cache.
export function terrainBudget(width: number, compact: boolean, high: boolean) {
  if (!high) return tileBudget.compact;
  return !compact && width >= 2048 ? tileBudget.wide : tileBudget.high;
}

// Each overview covers a square of the original tiles at the same pixel size.
export const tileSpans = [1, 2, 4, 8] as const;
export type TileSpan = (typeof tileSpans)[number];

// A key identifies a texture slot's contents. Ride puts the 2 × 2
// overviews after the native tiles, while Globe uses one grid at a time.
export const horizonSpan = 2;
const nativeTileCount = tileGrid.columns * tileGrid.rows;

export function horizonKey(id: number) {
  return nativeTileCount + id;
}

export function isHorizonTile(key: number) {
  return key >= nativeTileCount;
}

export function tileAddress(key: number, span: TileSpan): { id: number; span: TileSpan } {
  return isHorizonTile(key) ? { id: key - nativeTileCount, span: horizonSpan } : { id: key, span };
}

// The same file can be a Globe overview or part of the Ride horizon.
// A repeated number at any other resolution identifies a different image.
export function keyOnGrid(key: number, from: TileSpan, to: TileSpan) {
  if (from === to) return key;
  if (from === horizonSpan && to === 1) return horizonKey(key);
  if (to === horizonSpan && isHorizonTile(key)) return key - nativeTileCount;
  return undefined;
}

// All grids share the same origin, and each coarser cell contains a whole
// number of finer cells. Compare IDs only after projecting to the same grid.
export function tilesOverlap(a: number, aSpan: TileSpan, b: number, bSpan: TileSpan): boolean {
  if (aSpan > bSpan) return tilesOverlap(b, bSpan, a, aSpan);

  const columns = tileGrid.columns / aSpan;
  const scale = bSpan / aSpan;
  const x = Math.floor((a % columns) / scale);
  const y = Math.floor(a / columns / scale);

  return y * (columns / scale) + x === b;
}

export function tileIndex(longitude: number, latitude: number, span: TileSpan = 1) {
  const columns = tileGrid.columns / span;
  const rows = tileGrid.rows / span;
  const degreesEast = T.MathUtils.euclideanModulo(longitude + 180, 360);
  const column = Math.floor(degreesEast / (360 / columns));
  const row = T.MathUtils.clamp(Math.floor((90 - latitude) / (180 / rows)), 0, rows - 1);

  return row * columns + column;
}

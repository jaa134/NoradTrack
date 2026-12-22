import * as T from "three";

// The CPU selection and surface shader must agree on the mosaic and cutoff.
export const tileGrid = {
  columns: 48,
  rows: 24,
  tileSize: 900,
  maxTexelsPerPixel: 7,
} as const;

export const tileBudget = { compact: 4, high: 9 } as const;

// Each overview covers a square of the original tiles at the same pixel size.
export const tileSpans = [1, 2, 4, 8] as const;
export type TileSpan = (typeof tileSpans)[number];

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

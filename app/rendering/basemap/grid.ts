import TileGrid from "ol/tilegrid/TileGrid.js";
import { tileGrid, tileSpans } from "../terrain/grid";
import { tileURL } from "../texturePaths";

export const mapExtent = [-180, -90, 180, 90];
export const mapProjection = "EPSG:4326";

const { columns, tileSize } = tileGrid;

// OpenLayers zooms from coarse to fine. The globe lists the native tiles first.
const spansByZoom = [...tileSpans].reverse();

export function createMapTileGrid(pixelRatio: number) {
  // OpenLayers measures resolution in degrees per CSS pixel. The source image
  // stays 900 px wide even when the display can fit more pixels into a tile.
  const displaySize = Math.round(tileSize / pixelRatio);
  const resolutions = spansByZoom.map((span) => (360 * span) / (columns * displaySize));

  return new TileGrid({ extent: mapExtent, tileSize: displaySize, resolutions });
}

export function mapTileURL(zoom: number, column: number, row: number) {
  const span = spansByZoom[zoom]!;
  const columnsAtZoom = columns / span;

  return tileURL(row * columnsAtZoom + column, span);
}

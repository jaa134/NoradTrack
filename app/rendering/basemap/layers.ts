import ImageLayer from "ol/layer/Image.js";
import TileLayer from "ol/layer/Tile.js";
import Static from "ol/source/ImageStatic.js";
import ImageTile from "ol/source/ImageTile.js";
import { imageryFadeMs } from "../terrain/fade";
import { tileGrid } from "../terrain/grid";
import { textureURL } from "../texturePaths";
import { createAtlasLayer } from "./atlas";
import { loadDaylightTile } from "./daylight";
import { createMapTileGrid, mapExtent, mapProjection } from "./grid";

export const mapStyles = ["Dark", "Light", "Satellite"] as const;

const globalImageWidth = 4096;

interface DisplayOptions {
  pixelRatio: number;
  compact: boolean;
  reducedMotion: boolean;
}

function globalImage(name: "earth" | "atlas") {
  return new ImageLayer({
    visible: false,
    source: new Static({
      url: textureURL(`${name}-${globalImageWidth}`),
      projection: mapProjection,
      imageExtent: mapExtent,
    }),
  });
}

function createDetailLayer({ pixelRatio, compact, reducedMotion }: DisplayOptions) {
  // On desktop, blend the next level in before the current one stretches.
  const detailRatio = compact ? Math.min(pixelRatio, 1.5) : Math.min(pixelRatio, 2) * 1.2;
  const maxResolution = (360 * detailRatio) / globalImageWidth;

  return new TileLayer({
    visible: false,
    extent: mapExtent,
    maxResolution,
    cacheSize: compact ? 8 : 18,
    source: new ImageTile({
      projection: mapProjection,
      tileGrid: createMapTileGrid(detailRatio),
      tileSize: tileGrid.tileSize,
      wrapX: false,
      transition: reducedMotion ? 0 : imageryFadeMs,
      loader: loadDaylightTile,
    }),
  });
}

export function createBasemap(display: DisplayOptions) {
  const atlas = createAtlasLayer();
  const atlasFallback = globalImage("atlas");
  let atlasFailed = false;

  atlas.getSource()!.once("featuresloaderror", () => {
    // The user may have switched to Satellite during the download.
    atlasFailed = true;
    atlasFallback.setVisible(atlas.getVisible());
    atlas.setVisible(false);
  });

  // Keep the world image underneath local tiles during loading and failures.
  const earth = globalImage("earth");
  const detail = createDetailLayer(display);
  const layers = [atlas, atlasFallback, earth, detail];

  function setStyle(style: (typeof mapStyles)[number], lightGraphics: boolean) {
    const satellite = style === "Satellite";

    atlas.setVisible(!satellite && !atlasFailed);
    atlasFallback.setVisible(!satellite && atlasFailed);

    earth.setVisible(satellite);
    detail.setVisible(satellite && !lightGraphics);
  }

  function dispose() {
    // Evict tiles now so active requests stop and cached bitmaps are closed.
    if (detail.hasRenderer()) detail.getRenderer()?.getTileCache().clear();

    for (const layer of layers) {
      layer.getSource()?.dispose();
      layer.dispose();
    }
  }

  return { layers, setStyle, dispose };
}

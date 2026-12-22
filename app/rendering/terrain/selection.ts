import * as T from "three";
import { tileGrid, tileIndex, tileSpans, type TileSpan } from "./grid";
import { centerFirstSamples, projectSurface } from "./projection";
import { selectRideTiles } from "./rideTiles";

export interface TileView {
  budget: number;
  viewportHeight: number;
  /** Globe selects a uniform resolution. Oblique views can mix two resolutions. */
  singleGrid: boolean;
}

interface TileSelection {
  span: TileSpan;
  ids: readonly number[];
}

const noTiles: TileSelection = { span: 1, ids: [] };
const globeSamples = centerFirstSamples(8);

function selectTiles(camera: T.PerspectiveCamera, view: TileView): TileSelection {
  const { budget, viewportHeight, singleGrid } = view;
  if (budget <= 0 || viewportHeight <= 0) return noTiles;

  const { centerDensity, probe } = projectSurface(camera, viewportHeight, singleGrid);

  if (!singleGrid) {
    if (centerDensity >= tileGrid.maxTexelsPerPixel) return noTiles;
    return { span: 1, ids: selectRideTiles(budget, probe) };
  }

  // On Globe, choose one grid for the entire viewport. Probe one extra
  // tile to detect overflow and allow for twice the density at the edges.
  for (const span of tileSpans) {
    if (centerDensity / span >= tileGrid.maxTexelsPerPixel / 2) continue;

    const ids: number[] = [];

    for (const { x, y } of globeSamples) {
      const sample = probe(x, y, span);
      if (!sample) continue;

      const id = tileIndex(sample.longitude, sample.latitude, span);
      if (ids.includes(id)) continue;

      ids.push(id);
      if (ids.length > budget) break;
    }

    if (ids.length > 0 && ids.length <= budget) return { span, ids };
  }

  return noTiles;
}

// Three mutates cameras in place. Snapshot only the inputs that affect which
// tiles are visible, so animation and image arrivals can reuse the last result.
export function createTileSelector() {
  const position = new T.Vector3();
  const rotation = new T.Quaternion();
  let previous: (TileView & { aspect: number; fov: number; zoom: number }) | undefined;
  let selection = noTiles;

  return (camera: T.PerspectiveCamera, view: TileView) => {
    const { aspect, fov, zoom } = camera;
    const { budget, viewportHeight, singleGrid } = view;

    if (
      previous &&
      previous.budget === budget &&
      previous.viewportHeight === viewportHeight &&
      previous.singleGrid === singleGrid &&
      previous.aspect === aspect &&
      previous.fov === fov &&
      previous.zoom === zoom &&
      position.equals(camera.position) &&
      rotation.equals(camera.quaternion)
    ) {
      return selection;
    }

    previous = { budget, viewportHeight, singleGrid, aspect, fov, zoom };
    position.copy(camera.position);
    rotation.copy(camera.quaternion);
    selection = selectTiles(camera, view);
    return selection;
  };
}

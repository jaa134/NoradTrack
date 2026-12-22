import * as T from "three";
import { tileGrid, tileIndex, tileSpans, type TileSpan } from "./grid";

export interface TileView {
  budget: number;
  viewportHeight: number;
  fullViewport: boolean;
}

interface TileSelection {
  span: TileSpan;
  ids: readonly number[];
}

const noTiles: TileSelection = { span: 1, ids: [] };

function centerFirstSamples(offsets: number[]) {
  return offsets
    .flatMap((x) => offsets.map((y) => ({ x, y })))
    .sort((a, b) => a.x ** 2 + a.y ** 2 - b.x ** 2 - b.y ** 2);
}

const nativeOnly = [1] as const;
const foregroundSamples = centerFirstSamples([0, -0.48, 0.48, -0.91, 0.91]);
const viewportSamples = centerFirstSamples(Array.from({ length: 17 }, (_, i) => i / 8 - 1));

function tileAlongRay(eye: T.Vector3, ray: T.Vector3, eyeRadiusSquared: number, texelsPerUnit: number, span: TileSpan) {
  // Intersect the viewing ray with a unit sphere centered at the origin.
  const projection = -eye.dot(ray);
  const discriminant = projection * projection - eyeRadiusSquared + 1;
  if (projection <= 0 || discriminant <= 0) return;

  const incidence = Math.sqrt(discriminant);
  const range = projection - incidence;
  const x = eye.x + ray.x * range;
  const y = eye.y + ray.y * range;
  const z = eye.z + ray.z * range;

  // Grazing views and converging meridians near the poles shrink the
  // projected tile. Skip images too small to affect a screen pixel.
  const scale = Math.min(incidence, Math.sqrt(x * x + z * z));
  if (range * texelsPerUnit >= tileGrid.maxTexelsPerPixel * scale) return;

  const longitude = T.MathUtils.radToDeg(Math.atan2(-z, x));
  const latitude = T.MathUtils.radToDeg(Math.asin(y));
  return tileIndex(longitude, latitude, span);
}

function selectTiles(camera: T.PerspectiveCamera, view: TileView, ray: T.Vector3): TileSelection {
  const { budget, viewportHeight, fullViewport } = view;
  if (budget <= 0 || viewportHeight <= 0) return noTiles;

  const eyeRadiusSquared = camera.position.lengthSq();
  const altitude = Math.sqrt(eyeRadiusSquared) - 1;
  const halfView = Math.tan(T.MathUtils.degToRad(camera.getEffectiveFOV() / 2));
  const mosaicWidth = tileGrid.columns * tileGrid.tileSize;
  const nativeTexelsPerUnit = (halfView * mosaicWidth) / (Math.PI * viewportHeight);

  // Ride limits the search to the nearby foreground. Globe includes the
  // perimeter and corners, probing one extra tile to detect overflow.
  const samples = fullViewport ? viewportSamples : foregroundSamples;
  const limit = fullViewport ? budget + 1 : budget;
  const reach = fullViewport ? Infinity : (2 * Math.PI) / (tileGrid.columns * altitude);
  const halfWidth = Math.min(halfView * camera.aspect, reach);
  const halfHeight = Math.min(halfView, reach);

  // On Globe, allow for twice the center density near the edges. Otherwise
  // a fine grid can appear to fit only because its outer tiles faded out.
  const spans = fullViewport ? tileSpans : nativeOnly;
  const densityLimit = fullViewport ? tileGrid.maxTexelsPerPixel / 2 : tileGrid.maxTexelsPerPixel;

  for (const span of spans) {
    const texelsPerUnit = nativeTexelsPerUnit / span;
    if (altitude * texelsPerUnit >= densityLimit) continue;

    const ids: number[] = [];

    for (const { x, y } of samples) {
      ray
        .set(x * halfWidth, y * halfHeight, -1)
        .normalize()
        .applyQuaternion(camera.quaternion);

      const id = tileAlongRay(camera.position, ray, eyeRadiusSquared, texelsPerUnit, span);
      if (id === undefined || ids.includes(id)) continue;

      ids.push(id);
      if (ids.length >= limit) break;
    }

    // Choose one grid for the whole screen before requesting any images.
    if (ids.length > 0 && ids.length <= budget) return { span, ids };
  }

  return noTiles;
}

// Three mutates cameras in place. Snapshot only the inputs that affect which
// tiles are visible, so animation and image arrivals can reuse the last result.
export function createTileSelector() {
  const position = new T.Vector3();
  const rotation = new T.Quaternion();
  const ray = new T.Vector3();
  let previous: (TileView & { aspect: number; fov: number; zoom: number }) | undefined;
  let selection = noTiles;

  return (camera: T.PerspectiveCamera, view: TileView) => {
    const { aspect, fov, zoom } = camera;
    const { budget, viewportHeight, fullViewport } = view;

    if (
      previous &&
      previous.budget === budget &&
      previous.viewportHeight === viewportHeight &&
      previous.fullViewport === fullViewport &&
      previous.aspect === aspect &&
      previous.fov === fov &&
      previous.zoom === zoom &&
      position.equals(camera.position) &&
      rotation.equals(camera.quaternion)
    ) {
      return selection;
    }

    previous = { budget, viewportHeight, fullViewport, aspect, fov, zoom };
    position.copy(camera.position);
    rotation.copy(camera.quaternion);
    selection = selectTiles(camera, view, ray);
    return selection;
  };
}

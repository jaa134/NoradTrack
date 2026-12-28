import * as T from "three";
import { horizonSpan, tileGrid } from "./grid";

export interface SurfaceHit {
  longitude: number;
  latitude: number;
  footprint: number;
}

// At the center of the globe, one radian covers focalLength / altitude
// pixels. Estimate the texture width needed to maintain that scale.
export function desktopGlobeDetail(radius: number, focalLength: number) {
  // Fit Earth sits at 3.53 radii. On the first zoom (2.75), let the
  // 4K map cover smaller globes while larger ones start loading tiles.
  if (radius < 2.65) return "tiles";

  const worldPixels = (2 * Math.PI * focalLength) / (radius - 1);
  if (radius < 3.25) return worldPixels >= 4096 ? "tiles" : "global";

  // Large displays can already stretch the 2K base map at Fit Earth.
  return worldPixels >= 2048 * 1.25 ? "global" : "base";
}

export function centerFirstSamples(steps: number) {
  const offsets = Array.from({ length: 2 * steps + 1 }, (_, i) => i / steps - 1);

  return offsets
    .flatMap((x) => offsets.map((y) => ({ x, y })))
    .sort((a, b) => a.x ** 2 + a.y ** 2 - b.x ** 2 - b.y ** 2);
}

// Intersect screen rays with a unit sphere. The caller consumes each hit
// before the next probe, so the whole viewport shares one ray and result.
export function projectSurface(camera: T.PerspectiveCamera, viewportHeight: number, singleGrid: boolean) {
  const eye = camera.position;
  const eyeRadiusSquared = eye.lengthSq();

  // Unproject around the same optical center Three uses for the globe.
  const { 0: scaleX, 5: scaleY, 8: offsetX, 9: offsetY } = camera.projectionMatrix.elements;
  const halfWidth = 1 / scaleX;
  const halfHeight = 1 / scaleY;

  const mosaicWidth = tileGrid.columns * tileGrid.tileSize;
  const texelsPerUnit = (halfHeight * mosaicWidth) / (Math.PI * viewportHeight);
  const centerDensity = (Math.sqrt(eyeRadiusSquared) - 1) * texelsPerUnit;
  const maxFootprint = tileGrid.maxTexelsPerPixel * (singleGrid ? 1 : horizonSpan * tileGrid.horizonAnisotropy);

  const ray = new T.Vector3();
  const hit: SurfaceHit = { longitude: 0, latitude: 0, footprint: 0 };

  function probe(screenX: number, screenY: number, span = 1) {
    ray
      .set((screenX + offsetX) * halfWidth, (screenY + offsetY) * halfHeight, -1)
      .normalize()
      .applyQuaternion(camera.quaternion);

    const projection = -eye.dot(ray);
    const discriminant = projection * projection - eyeRadiusSquared + 1;
    if (projection <= 0 || discriminant <= 0) return;

    const incidence = Math.sqrt(discriminant);
    const range = projection - incidence;
    const x = eye.x + ray.x * range;
    const y = eye.y + ray.y * range;
    const z = eye.z + ray.z * range;

    // A grazing angle and converging meridians shrink the projected tile.
    const scale = Math.min(incidence, Math.sqrt(x * x + z * z));
    hit.footprint = (range * texelsPerUnit) / (scale * span);
    if (hit.footprint >= maxFootprint) return;

    hit.longitude = T.MathUtils.radToDeg(Math.atan2(-z, x));
    hit.latitude = T.MathUtils.radToDeg(Math.asin(y));
    return hit;
  }

  return { centerDensity, probe };
}

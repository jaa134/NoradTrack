import * as T from "three";

const side = 900;
const columns = 24;
const rows = 12;
const slots = 9;
export const textureURL = (path: string) => "/textures/" + path + ".webp";

export function tileIndex(lon: number, lat: number) {
  const column = Math.floor(((((lon + 180) % 360) + 360) % 360) / 15);
  const row = T.MathUtils.clamp(Math.floor((90 - lat) / 15), 0, rows - 1);
  return row * columns + column;
}

// Intersect a sample of screen rays with Earth. This also covers the grazing
// view in Ride, where the camera's center ray may point into empty space.
export function visibleTiles(camera: T.PerspectiveCamera, limit: number) {
  if (limit <= 0) return [];
  const out = new Set<number>();
  const eye = camera.position,
    ray = new T.Vector3(),
    point = new T.Vector3();
  const h = Math.tan((camera.fov * Math.PI) / 360);

  for (const y of [0, -0.48, 0.48, -0.91, 0.91])
    for (const x of [0, -0.48, 0.48, -0.91, 0.91]) {
      ray
        .set(x * h * camera.aspect, y * h, -1)
        .normalize()
        .applyQuaternion(camera.quaternion);

      const q = -eye.dot(ray),
        disc = q * q - eye.lengthSq() + 1;
      if (q <= 0 || disc < 0) continue;

      point
        .copy(eye)
        .addScaledVector(ray, q - Math.sqrt(disc))
        .normalize();

      out.add(tileIndex((Math.atan2(-point.z, point.x) * 180) / Math.PI, (Math.asin(point.y) * 180) / Math.PI));
      if (out.size >= limit) return [...out];
    }

  return [...out];
}

function arrayMap(size: number, count: number) {
  const map = new T.DataArrayTexture(new Uint8Array(size * size * count * 4), size, size, count);
  map.magFilter = map.minFilter = T.LinearFilter;
  map.needsUpdate = true;
  return map;
}

export function terrainCache(request: () => void) {
  let texture = arrayMap(1, 1);
  const index = Array.from({ length: slots }, () => new T.Vector2(-1, 0));
  const uniforms = { tiles: { value: texture }, tileIndex: { value: index }, detailMix: { value: 0 } };

  const loader = new T.ImageLoader();
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = side;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;

  let goal: number[] = [];
  let capacity = 0;

  let loading = 0;
  let timer = 0;
  let closed = false;
  let settled = false;

  const pending = new Set<number>();
  const failed = new Set<number>();
  const ages = new Array<number>(slots).fill(0);

  function allocate(size: number) {
    texture.dispose();
    texture = size ? arrayMap(side, size) : arrayMap(1, 1);
    uniforms.tiles.value = texture;
    index.forEach((v) => v.set(-1, 0));
    capacity = size;
  }

  async function read(id: number) {
    pending.add(id);
    loading++;

    try {
      const image = await loader.loadAsync(textureURL("detail/" + id));
      if (closed || !goal.includes(id) || !capacity) return;
      let slot = -1;

      for (let i = 0; i < capacity; i++) {
        if (goal.includes(index[i]!.x)) continue;
        if (slot === -1 || ages[i]! < ages[slot]!) slot = i;
      }

      if (slot === -1) return;
      ctx.drawImage(image, 0, 0);
      const pixels = ctx.getImageData(0, 0, side, side).data;
      const data = texture.image.data as Uint8Array;
      data.set(pixels, slot * pixels.length);
      texture.addLayerUpdate(slot);
      texture.needsUpdate = true;
      index[slot]!.set(id, 0);
      ages[slot] = performance.now();
      request();
    } catch {
      // A missing tile keeps the coarse global map visible.
      failed.add(id);
      if (!closed) request();
    } finally {
      pending.delete(id);
      loading--;
      pump();
    }
  }

  function pump() {
    if (closed || !settled) return;

    for (const id of goal) {
      if (loading >= 2) break;
      if (index.some((v) => v.x === id) || pending.has(id) || failed.has(id)) continue;
      void read(id);
    }
  }

  function update(camera: T.PerspectiveCamera, budget: number, now: number, reduced: boolean) {
    const radius = camera.position.length();
    const mix = 1 - T.MathUtils.smoothstep(radius, 1.15, 1.6);
    uniforms.detailMix.value = budget ? mix : 0;
    const wanted = budget && mix > 0 ? visibleTiles(camera, budget) : [];
    if (!budget && capacity) allocate(0);

    if (
      wanted.length !== goal.length ||
      wanted.some((id, i) => id !== goal[i]) ||
      (wanted.length && budget !== capacity)
    ) {
      goal = wanted;
      if (wanted.length && budget !== capacity) allocate(budget);
      clearTimeout(timer);
      settled = false;
      if (wanted.length)
        timer = window.setTimeout(() => {
          settled = true;
          pump();
        }, 240);
    }

    for (let i = 0; i < capacity; i++) {
      const entry = index[i]!;
      if (entry.x < 0 || entry.y === 1) continue;
      entry.y = reduced ? 1 : T.MathUtils.smoothstep(now - ages[i]!, 0, 360);
      if (entry.y < 1) request();
    }

    if (!wanted.length) return "";
    if (wanted.some((id) => index.some((entry) => entry.x === id))) return "High detail · 21,600 × 10,800 mosaic";
    return wanted.every((id) => failed.has(id))
      ? "Using the global map. Local imagery is unavailable."
      : "Loading local imagery…";
  }

  return {
    uniforms,
    update,
    dispose() {
      closed = true;
      clearTimeout(timer);
      texture.dispose();
    },
  };
}

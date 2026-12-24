import { Vector3, type PerspectiveCamera, type Texture } from "three";
import type { useTracker } from "../stores/tracker";
import { sunAt } from "../lib/orbit";

// Reuse the Three camera on devices without WebGL 2. Cache the surface between
// updates so a moving catalog normally costs only one draw of the point layer.
export function canvasGlobe(canvas: HTMLCanvasElement, tracker: ReturnType<typeof useTracker>) {
  const ctx = canvas.getContext("2d")!;
  const earth = document.createElement("canvas");
  const bitmap = earth.getContext("2d")!;
  const cache = new WeakMap<Texture, Uint8ClampedArray>();

  function pixels(map: Texture) {
    const cached = cache.get(map);
    if (cached) return cached;
    const image = map.image as HTMLImageElement | null;
    if (!image?.naturalWidth) return;
    const tile = document.createElement("canvas");
    tile.width = 1024;
    tile.height = 512;
    const c = tile.getContext("2d")!;
    c.drawImage(image, 0, 0, tile.width, tile.height);
    const raw = c.getImageData(0, 0, 1024, 512).data;
    cache.set(map, raw);
    return raw;
  }

  let key = "";
  const delta = new Vector3(),
    tmp = new Vector3(),
    test = new Vector3();

  function render(
    camera: PerspectiveCamera,
    maps: { earth: Texture; night: Texture; atlas: Texture; clouds: Texture },
  ) {
    const w = canvas.width,
      h = canvas.height;
    const surface = pixels(tracker.style === "Atlas" ? maps.atlas : maps.earth);
    const night = pixels(maps.night);
    const clouds = tracker.showClouds && tracker.style === "Earth" ? pixels(maps.clouds) : undefined;
    if (!surface || !w || !h) return;

    camera.updateMatrixWorld();
    const eye = camera.position;
    const { 5: scaleY, 8: offsetX, 9: offsetY } = camera.projectionMatrix.elements;

    const stamp = [
      w,
      h,
      ...eye.toArray(),
      ...camera.quaternion.toArray(),
      tracker.style,
      tracker.showSun,
      !!night,
      !!clouds,
      scaleY,
      offsetX,
      offsetY,
      Math.floor(tracker.time / 60000),
    ].join("|");

    if (stamp !== key) {
      key = stamp;
      const ratio = Math.min(1, 680 / Math.max(w, h));
      const W = (earth.width = Math.max(1, Math.round(w * ratio))),
        H = (earth.height = Math.max(1, Math.round(h * ratio)));
      const frame = bitmap.createImageData(W, H),
        buf = frame.data;

      const [sx, sy, sz] = sunAt(tracker.time);
      const right = new Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
      const up = new Vector3(0, 1, 0).applyQuaternion(camera.quaternion);
      const front = new Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
      const focal = (H * scaleY) / 2;
      const B = eye.lengthSq() - 1;

      // Cast rays through pixel centers. Half a source pixel is visible
      // when the software renderer scales this bitmap up to the window.
      const centerX = (W * (1 - offsetX)) / 2 - 0.5;
      const centerY = (H * (1 + offsetY)) / 2 - 0.5;

      const opacity = (tracker.mode === "Ride" ? 0.94 : 0.4) / 255;
      const atlas = tracker.style === "Atlas",
        light = tracker.showSun;

      for (let j = 0, k = 0; j < H; j++)
        for (let i = 0; i < W; i++, k += 4) {
          const x = (i - centerX) / focal,
            y = (centerY - j) / focal;
          const dx = front.x + x * right.x + y * up.x,
            dy = front.y + x * right.y + y * up.y,
            dz = front.z + x * right.z + y * up.z;
          const length = 1 + x * x + y * y;
          const q = -(dx * eye.x + dy * eye.y + dz * eye.z);
          if (q <= 0) continue;
          const d = q * q - length * B;

          if (d < 0) {
            if (d > -0.18) {
              buf[k] = 55;
              buf[k + 1] = 138;
              buf[k + 2] = 236;
              buf[k + 3] = 146 * Math.exp(42 * d);
            }

            continue;
          }

          const t = (q - Math.sqrt(d)) / length;
          const a = eye.x + t * dx,
            b = eye.y + t * dy,
            c = eye.z + t * dz;
          const offset =
            4 *
            (Math.min(1023, Math.floor((0.5 + Math.atan2(-c, a) / (2 * Math.PI)) * 1024)) +
              1024 * Math.min(511, Math.floor((0.5 - Math.asin(Math.max(-1, Math.min(1, b))) / Math.PI) * 512)));

          const dot = light ? a * sx + b * sy + c * sz : 0.7;
          const blend = Math.min(1, Math.max(0, (dot + 0.15) / 0.29));
          const day = blend * blend * (3 - 2 * blend);
          const rim = (1 - Math.sqrt(d / length)) ** 3;
          const gain = atlas ? 0.62 + 0.42 * day : 0.09 + day * (0.46 + 0.61 * Math.max(0, dot));
          const emission = atlas ? 0 : (1 - day) * Math.max(0, (night?.[offset] ?? 0) - 21);

          buf[k] = surface[offset]! * gain + rim * 66 + emission * 1.62;
          buf[k + 1] = surface[offset + 1]! * gain + rim * 134 + emission * 1.26 + (atlas ? 0 : 6);
          buf[k + 2] = surface[offset + 2]! * gain + rim * 210 + emission * 0.72 + (atlas ? 0 : 15);

          if (clouds) {
            const alpha = clouds[offset]! * opacity;
            const lit = 0.08 + day * (0.39 + 0.62 * Math.max(0, dot));

            for (let channel = 0; channel < 3; channel++) {
              const i = k + channel;
              buf[i] = buf[i]! * (1 - alpha) + (219 + channel * 16) * lit * alpha;
            }
          }

          buf[k + 3] = 255;
        }

      bitmap.putImageData(frame, 0, 0);
    }

    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(earth, 0, 0, w, h);
    if (tracker.mode === "Ride") return;

    function project() {
      delta.subVectors(tmp, eye);
      const t = Math.max(0, Math.min(1, -delta.dot(eye) / delta.lengthSq()));
      if (test.copy(eye).addScaledVector(delta, t).lengthSq() < 0.99999) return false;
      tmp.project(camera);
      if (Math.abs(tmp.x) > 1 || Math.abs(tmp.y) > 1 || Math.abs(tmp.z) > 1) return false;
      tmp.x = (1 + tmp.x) * w * 0.5;
      tmp.y = (1 - tmp.y) * h * 0.5;
      return true;
    }

    if (tracker.data && !tracker.data.slots) {
      const size = tracker.mask.length < 500 ? 4 : w < 600 ? 1.15 : 1.6;

      ctx.fillStyle =
        tracker.mask.length < 500 ? "#82ecffd6" : tracker.detail && !tracker.focusHint ? "#77e6ff55" : "#77e6ff91";

      for (const i of tracker.mask) {
        tmp.fromArray(tracker.data.points, i * 3);
        if (project()) ctx.fillRect(tmp.x - size / 2, tmp.y - size / 2, size, size);
      }
    }

    if (tracker.showPath) {
      ctx.beginPath();
      ctx.strokeStyle = "#75f2db";
      ctx.lineWidth = 1.4;
      let drawing = false;

      for (const pt of tracker.path) {
        tmp.fromArray(pt.p);

        if (!project()) {
          drawing = false;
          continue;
        }

        if (drawing) ctx.lineTo(tmp.x, tmp.y);
        else ctx.moveTo(tmp.x, tmp.y);
        drawing = true;
      }

      ctx.stroke();
    }
  }

  return { render };
}

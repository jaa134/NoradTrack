import * as T from "three";
import type { Sample } from "../lib/orbit";
import { trailTint, type TrailColor } from "./orbitSamples";

// Age is measured in half-orbits. The first 12% of the trail fades faster
// so the direction of travel stays clear even with the clock paused.
function trailOpacity(age: number) {
  const nearSatellite = 1 - T.MathUtils.smoothstep(age, 0, 0.12);
  const history = 1 - T.MathUtils.smoothstep(age, 0, 1);

  return 0.14 + 0.36 * history + 0.5 * nearSatellite;
}

function trailGeometry(count: number) {
  const geometry = new T.BufferGeometry();
  const positions = new T.BufferAttribute(new Float32Array(count * 3), 3);
  const colors = new T.BufferAttribute(new Float32Array(count * 4), 4);

  geometry.setAttribute("position", positions.setUsage(T.DynamicDrawUsage));
  geometry.setAttribute("color", colors.setUsage(T.DynamicDrawUsage));
  return geometry;
}

export function createOrbitTrail() {
  const material = new T.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.96 });
  const line = new T.Line(trailGeometry(0), material);
  line.frustumCulled = false;

  const tint = new T.Color();
  let samples: readonly Sample[] = [];
  let colorMode: TrailColor | undefined;
  let lastSecond = NaN;

  // The worker replaces the sample array on each orbital prediction.
  // Most updates have the same point count and can reuse both buffers.
  function setPositions(points: readonly Sample[]) {
    if (points.length !== samples.length) {
      line.geometry.dispose();
      line.geometry = trailGeometry(points.length);
    }

    const positions = line.geometry.getAttribute("position");
    points.forEach(({ p }, i) => positions.setXYZ(i, p[0], p[1], p[2]));
    positions.needsUpdate = true;
    samples = points;
  }

  function update(points: readonly Sample[], mode: TrailColor, time: number) {
    const second = Math.floor(time / 1000);
    const pathChanged = points !== samples;
    const recolor = pathChanged || mode !== colorMode;
    if (!recolor && second === lastSecond) return;

    if (pathChanged) setPositions(points);

    const colors = line.geometry.getAttribute("color");
    const halfOrbitMs = (points.at(-1)!.time - points[0]!.time) / 2;

    for (let i = 0; i < points.length; i++) {
      const point = points[i]!;

      if (recolor) {
        tint.set(trailTint(point, mode));
        colors.setXYZ(i, tint.r, tint.g, tint.b);
      }

      const age = halfOrbitMs > 0 ? (time - point.time) / halfOrbitMs : 0;
      colors.setW(i, trailOpacity(age));
    }

    colors.needsUpdate = true;
    lastSecond = second;
    colorMode = mode;
  }

  return { line, update };
}

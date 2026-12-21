import * as T from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

// A generic observation satellite. Build the hull and cell grid once, batching
// all opaque parts into a single draw call with per-vertex surface colours.
export type Model = "ISS" | "Hubble" | "GPS" | "Starlink" | "Satellite";

export function modelFor(id: number, name: string): Model {
  if (id === 25544) return "ISS";
  if (id === 20580) return "Hubble";
  if (name.startsWith("STARLINK")) return "Starlink";
  if (name.includes("NAVSTAR") || name.startsWith("GPS ")) return "GPS";
  return "Satellite";
}

export function makeSpacecraft(model: Model = "Satellite") {
  const pieces: T.BufferGeometry[] = [];
  const foil = 0xc68c42,
    copper = 0xe1aa5a,
    metal = 0xbacbdc,
    white = 0xedf1f4,
    shadow = 0x233445;

  function part(g: T.BufferGeometry, c: number, x: number, y: number, z: number) {
    const p = g.index ? g.toNonIndexed() : g;
    if (p !== g) g.dispose();
    p.translate(x, y, z);
    const color = new T.Color(c);
    const count = p.getAttribute("position").count;
    const colors = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) color.toArray(colors, i * 3);
    p.setAttribute("color", new T.BufferAttribute(colors, 3));
    pieces.push(p);
  }

  const block = (x: number, y: number, z: number, w: number, h: number, d: number, c: number) =>
    part(new T.BoxGeometry(w, h, d), c, x, y, z);
  const tube = (y: number, b: number, t: number, h: number, c: number, z = 0, x = 0) =>
    part(new T.CylinderGeometry(t, b, h, 32), c, x, y, z);

  function panel(x: number, y: number, z: number, w: number, d: number, n: number, m: number, gold = false) {
    block(x, y, z, w, 0.065, d, metal);
    block(x, y + 0.037, z, w - 0.06, 0.018, d - 0.06, shadow);
    const dx = (w - 0.12) / n,
      dz = (d - 0.12) / m;

    for (let i = 0; i < n; i++)
      for (let j = 0; j < m; j++) {
        const c = gold ? ((i + j) % 3 ? 0x954521 : 0xc06930) : (i + j) % 4 ? 0x1b4289 : 0x326cb9;
        block(x + dx * (i - (n - 1) / 2), y + 0.055, z + dz * (j - (m - 1) / 2), dx * 0.94, 0.025, dz * 0.94, c);
      }
  }

  function moduleZ(x: number, y: number, z: number, r: number, length: number, c: number) {
    part(new T.CylinderGeometry(r, r, length, 28).rotateX(Math.PI / 2), c, x, y, z);
  }

  if (model === "ISS") {
    block(0, 0, 0, 12, 0.29, 0.36, metal);
    for (let i = -10; i <= 10; i++) block(i * 0.54, 0.03, 0, 0.05, 0.38, 0.41, white);

    for (const sign of [-1, 1]) {
      for (const col of [3.1, 4, 5.05, 5.95]) {
        const x = sign * col;
        block(x, 0, 0, 0.21, 0.36, 0.58, shadow);

        for (const dir of [-1, 1]) {
          panel(x, 0.08, dir * 1.99, 0.79, 3.37, 2, 15, true);
          block(x, 0.145, dir * 1.99, 0.035, 0.035, 3.44, foil);
        }
      }

      for (const x of [1.25, 1.78, 2.31]) {
        block(x * sign, 0, -1.05, 0.49, 0.055, 2.55, white);
        for (let k = 0; k < 7; k++) block(x * sign, 0.04, -2.3 + k * 0.35, 0.47, 0.04, 0.019, metal);
      }

      moduleZ(0.55 * sign, -0.04, 1.34, 0.21, 1.1, white);
      moduleZ(sign * 0.74, 0, -1, 0.22, 1.58, metal);
      block(0.62 * sign, 0, 0.92, 1.24, 0.22, 0.26, white);
      panel(1.17 * sign, 0.03, 2.35, 1.65, 0.5, 8, 2);
      panel(1.37 * sign, 0.04, -2.9, 1.84, 0.55, 8, 2);
    }

    moduleZ(0, 0, 0, 0.29, 5.95, white);
    for (const z of [-2.8, -2, -1.24, -0.88, -0.18, 0.5, 1.16, 1.87, 2.45, 2.9]) moduleZ(0, 0, z, 0.32, 0.1, metal);
    moduleZ(0, 0, 3.19, 0.18, 0.45, shadow);
    tube(0.43, 0.22, 0.18, 0.58, white, 1);
    tube(0.8, 0.16, 0.26, 0.21, shadow, 1);
  } else if (model === "Hubble") {
    moduleZ(0, 0, 0.24, 1.03, 6.65, metal);
    moduleZ(0, 0, 1.25, 1.27, 2.8, white);
    for (const z of [-3.15, -2.95, -1.5, -0.3, 0.05, 1.95, 2.55, 3.48])
      moduleZ(0, 0, z, z > -0.5 ? 1.3 : 1.09, 0.13, shadow);
    moduleZ(0, 0, 3.59, 1, 0.22, metal);
    moduleZ(0, 0, 3.73, 0.89, 0.12, 0x06182b);
    part(new T.CylinderGeometry(1.01, 1.01, 0.09, 36).rotateX(0.24), white, 0, 1.26, 3.78);

    for (const sign of [-1, 1]) {
      block(sign * 1.45, 0, 0, 1.4, 0.21, 0.24, foil);
      panel(sign * 3.63, 0.03, 0, 3.82, 2.46, 9, 6);
      tube(1.01, 0.08, 0.08, 1.36, metal, 1.25, sign * 0.95);
      tube(1.71, 0.23, 0.59, 0.35, white, 1.25, sign * 0.95);
    }
  } else if (model === "Starlink") {
    block(0, 0, 1.89, 4.51, 0.37, 2.09, metal);
    block(0, 0.21, 1.89, 4.24, 0.08, 1.81, 0xd6dce2);
    for (const x of [-1.68, -0.57, 0.57, 1.68]) tube(0.33, 0.32, 0.32, 0.15, white, 1.86, x);
    block(0, 0.05, 0.65, 4.3, 0.31, 0.42, shadow);
    for (let k = 0; k < 5; k++) panel(0, 0.17, -0.19 - k * 1.15, 4.27, 1.13, 12, 4);
    for (const x of [-1.98, 1.98]) moduleZ(x, 0, 2.98, 0.17, 0.35, copper);
  } else if (model === "GPS") {
    block(0, 0, 0, 1.86, 2.38, 1.94, foil);
    tube(1.3, 0.87, 0.72, 0.3, metal);
    tube(1.55, 0.71, 0.68, 0.23, white);
    for (let i = 0; i < 12; i++)
      tube(1.86, 0.08, 0.06, 0.5, copper, 0.54 * Math.cos((i * Math.PI) / 6), 0.54 * Math.sin((i * Math.PI) / 6));

    for (const sign of [-1, 1]) {
      block(sign * 1.32, 0, 0, 0.93, 0.23, 0.24, white);
      for (let k = 0; k < 3; k++) panel(sign * (2.19 + k * 1.42), 0, 0, 1.38, 2.63, 4, 9);
      block(sign * 0.83, 0.17, 1.04, 0.19, 2.49, 0.18, metal);
    }
  } else {
    block(0, 0, 0, 1.65, 1.32, 2.14, foil);
    block(0, 0.69, 0.03, 1.69, 0.1, 2.2, white);
    block(0, -0.68, 0, 1.7, 0.13, 2.2, metal);
    block(0, 0, 1.09, 1.38, 1.1, 0.1, metal);
    block(0, 0, 1.16, 1.21, 0.86, 0.045, shadow);
    for (let i = -3; i <= 3; i++) block(0, i * 0.108, 1.2, 1.15, 0.035, 0.055, metal);

    for (const side of [-1, 1]) {
      for (const z of [-0.96, 0.96]) block(0.8 * side, 0, z, 0.12, 1.41, 0.1, white);
      block(side * 1.13, 0, 0, 0.62, 0.14, 0.19, shadow);
      block(side * 1.34, 0, 0, 0.17, 0.35, 0.34, copper);
      for (const z of [-0.82, 0.82]) block(side * 3.53, -0.08, z, 4.4, 0.07, 0.07, metal);

      for (let n = 0; n < 3; n++) {
        const x = side * (2.16 + n * 1.42);
        block(x, 0, 0, 1.38, 0.068, 2.46, metal);
        block(x, 0.036, 0, 1.33, 0.025, 2.39, shadow);

        for (let i = 0; i < 4; i++)
          for (let j = 0; j < 8; j++) {
            block(
              x + (i - 1.5) * 0.329,
              0.055,
              (j - 3.5) * 0.296,
              0.311,
              0.018,
              0.277,
              (i + j + n) % 3 ? 0x214b99 : 0x2a5ead,
            );
          }

        for (const z of [-1.205, 1.205]) block(x, 0.052, z, 1.37, 0.05, 0.033, copper);
      }

      tube(0.97, 0.02, 0.013, 0.81, white, 0.83, side * 0.68);
      block(side * 0.57, 0.87, -0.65, 0.31, 0.28, 0.6, metal);
    }

    tube(0.87, 0.39, 0.24, 0.28, shadow);
    tube(1.12, 0.18, 0.65, 0.26, white);
    tube(1.27, 0.65, 0.65, 0.045, metal);
    tube(1.38, 0.044, 0.035, 0.24, shadow);
    tube(1.51, 0.09, 0.09, 0.1, copper);
  }

  const combined = mergeGeometries(pieces)!;
  pieces.forEach((piece) => piece.dispose());
  const ship = new T.Mesh(
    combined,
    new T.MeshStandardMaterial({ vertexColors: true, metalness: 0.24, roughness: 0.49 }),
  );
  ship.scale.setScalar(0.000009);
  ship.visible = false;
  return ship;
}

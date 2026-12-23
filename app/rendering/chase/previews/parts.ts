import * as T from "three";
import type { Model } from "../catalog";

export const foil = 0xc68c42;
export const copper = 0xe1aa5a;
export const metal = 0xbacbdc;
export const white = 0xedf1f4;
export const shadow = 0x233445;

interface Part {
  geometry: T.BufferGeometry;
  tint: number;
  x: number;
  y: number;
  z: number;
}

// Build one untextured mesh. Keep repeated parts as placements of the same
// geometry until we know the exact buffer sizes for the entire spacecraft.
export function createParts() {
  const parts: Part[] = [];
  let vertexCount = 0;

  function part(geometry: T.BufferGeometry, tint: number, x: number, y: number, z: number) {
    parts.push({ geometry, tint, x, y, z });
    vertexCount += geometry.index?.count ?? geometry.getAttribute("position").count;
  }

  function block(x: number, y: number, z: number, width: number, height: number, depth: number, tint: number) {
    part(new T.BoxGeometry(width, height, depth), tint, x, y, z);
  }

  function tube(y: number, base: number, top: number, height: number, tint: number, z = 0, x = 0) {
    part(new T.CylinderGeometry(top, base, height, 20), tint, x, y, z);
  }

  function panel(
    x: number,
    y: number,
    z: number,
    width: number,
    depth: number,
    columns: number,
    rows: number,
    gold = false,
  ) {
    block(x, y, z, width, 0.065, depth, metal);
    block(x, y + 0.037, z, width - 0.06, 0.018, depth - 0.06, shadow);

    // A cell only needs a front face. The frame supplies the back and edges.
    const dx = (width - 0.12) / columns;
    const dz = (depth - 0.12) / rows;
    const cell = new T.PlaneGeometry(dx * 0.94, dz * 0.94).rotateX(-Math.PI / 2);

    for (let i = 0; i < columns; i++) {
      const center = x + dx * (i - (columns - 1) / 2);

      for (let j = 0; j < rows; j++) {
        const blue = (i + j) % 4 ? 0x1b4289 : 0x326cb9;
        const amber = (i + j) % 3 ? 0x954521 : 0xc06930;
        part(cell, gold ? amber : blue, center, y + 0.05, z + dz * (j - (rows - 1) / 2));
      }
    }
  }

  function moduleZ(x: number, y: number, z: number, radius: number, length: number, tint: number) {
    part(new T.CylinderGeometry(radius, radius, length, 28).rotateX(Math.PI / 2), tint, x, y, z);
  }

  function rod(start: T.Vector3Tuple, end: T.Vector3Tuple, radius: number) {
    const origin = new T.Vector3(...start);
    const direction = new T.Vector3(...end).sub(origin);
    const center = origin.addScaledVector(direction, 0.5);
    const segment = new T.CylinderGeometry(radius, radius, direction.length(), 12);
    segment.applyQuaternion(new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), direction.normalize()));
    part(segment, metal, center.x, center.y, center.z);
  }

  function strip(x: number, y: number, z: number, width: number, depth: number, count: number) {
    const step = width / count;

    for (let i = 0; i < count; i++) {
      const center = x + step * (i - (count - 1) / 2);
      panel(center, y, z, step - 0.03, depth, 4, 8);
    }
  }

  function wings(start: number, end: number, depth: number, count: number, y = 0) {
    block(0, y, 0, start * 2, 0.17, 0.17, metal);
    for (const side of [-1, 1]) strip((side * (start + end)) / 2, y, 0, end - start, depth, count);
  }

  function finish() {
    const positions = new T.BufferAttribute(new Float32Array(vertexCount * 3), 3);
    const normals = new T.BufferAttribute(new Float32Array(vertexCount * 3), 3);
    const colors = new T.BufferAttribute(new Float32Array(vertexCount * 3), 3);
    const color = new T.Color();
    let offset = 0;

    for (const { geometry, tint, x, y, z } of parts) {
      const position = geometry.getAttribute("position");
      const normal = geometry.getAttribute("normal");
      const { index } = geometry;
      const count = index?.count ?? position.count;
      color.set(tint);

      for (let i = 0; i < count; i++) {
        const vertex = index ? index.getX(i) : i;
        positions.setXYZ(offset, position.getX(vertex) + x, position.getY(vertex) + y, position.getZ(vertex) + z);
        normals.setXYZ(offset, normal.getX(vertex), normal.getY(vertex), normal.getZ(vertex));
        colors.setXYZ(offset, color.r, color.g, color.b);
        offset++;
      }
    }

    const combined = new T.BufferGeometry();
    combined.setAttribute("position", positions);
    combined.setAttribute("normal", normals);
    combined.setAttribute("color", colors);

    const material = new T.MeshStandardMaterial({ vertexColors: true, metalness: 0.24, roughness: 0.49 });
    return new T.Mesh(combined, material);
  }

  return { part, block, tube, moduleZ, panel, rod, strip, wings, finish };
}

export type Parts = ReturnType<typeof createParts>;
export type PreviewBuilders = Partial<Record<Model, (parts: Parts) => void>>;

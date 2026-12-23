import { readFileSync } from "node:fs";

// The GLB header is followed by a JSON chunk describing the embedded mesh.
export function readSpacecraft(path: string) {
  const bytes = readFileSync("public" + path);
  const end = 20 + bytes.readUInt32LE(12);
  const asset = JSON.parse(bytes.toString("utf8", 20, end));
  const primitive = asset.meshes[0].primitives[0];
  const indices: number = asset.accessors[primitive.indices].count;

  return { bytes, asset, indices };
}

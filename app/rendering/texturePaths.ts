import type { TileSpan } from "./terrain/grid";

export const textureURL = (path: string) => "/textures/" + path + ".webp";

export type TileSource = "Earth" | "Atlas";

export function tileURL(id: number, span: TileSpan, source: TileSource = "Earth") {
  if (source === "Atlas") return textureURL(`atlas/${span}/${id}`);
  return textureURL(span === 1 ? `surface/${id}` : `surface/${span}/${id}`);
}

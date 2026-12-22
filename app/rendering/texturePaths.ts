import type { TileSpan } from "./terrain/grid";

export const textureURL = (path: string) => "/textures/" + path + ".webp";

export function tileURL(id: number, span: TileSpan) {
  return textureURL(span === 1 ? `surface/${id}` : `surface/${span}/${id}`);
}

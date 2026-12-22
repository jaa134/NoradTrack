import type { LoaderOptions } from "ol/source/DataTile.js";
import { mapTileURL } from "./grid";

const fileHeaderSize = 12;
const chunkHeaderSize = 8;
const decoder = new TextDecoder();

// Each surface WebP stores daytime color in VP8 and optional night lights in
// ALPH. Give the browser just the color chunk, avoiding a full canvas readback.
export function daylightWebP(buffer: ArrayBuffer) {
  const view = new DataView(buffer);
  let offset = fileHeaderSize;

  while (offset + chunkHeaderSize <= buffer.byteLength) {
    const tag = decoder.decode(new Uint8Array(buffer, offset, 4));
    const size = view.getUint32(offset + 4, true);
    const end = offset + chunkHeaderSize + size + (size % 2);
    if (end > buffer.byteLength) break;

    if (tag === "VP8 ") {
      const color = new Uint8Array(buffer, offset, end - offset);
      const header = buffer.slice(0, fileHeaderSize);

      // The RIFF length includes the WEBP tag and the padded color chunk.
      new DataView(header).setUint32(4, 4 + color.byteLength, true);
      return new Blob([header, color], { type: "image/webp" });
    }

    offset = end;
  }

  throw new Error("Missing WebP color data in surface tile");
}

export async function loadDaylightTile(zoom: number, column: number, row: number, { signal }: LoaderOptions) {
  const response = await fetch(mapTileURL(zoom, column, row), { signal });
  if (!response.ok) throw new Error("Surface tile unavailable");

  const daylight = daylightWebP(await response.arrayBuffer());
  const image = await createImageBitmap(daylight);

  // OpenLayers aborts the tile's signal on eviction, even during decoding.
  if (signal.aborted) {
    image.close();
    throw signal.reason;
  }

  signal.addEventListener("abort", () => image.close(), { once: true });
  return image;
}

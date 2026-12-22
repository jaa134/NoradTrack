import * as T from "three";
import palette from "../assets/data/aquaPalette.json";
import { textureURL } from "./texturePaths";

export const archiveDay = "2026-12-18";
export const observationDay = (now: number) => new Date(now - 86400000).toISOString().slice(0, 10);
const lookup: Record<string, number> = palette;

function coverage(data: Uint8ClampedArray, i: number) {
  return data[i + 3] ? lookup[(data[i]! << 16) | (data[i + 1]! << 8) | data[i + 2]!] : undefined;
}

// Green records the observation mask separately from the cloud percentage.
// Gaps in both satellite swaths are not observations of a clear sky.
export function combinePasses(a: Uint8ClampedArray, b: Uint8ClampedArray) {
  let valid = 0;

  for (let i = 0; i < a.length; i += 4) {
    const x = coverage(a, i),
      y = coverage(b, i);
    const value = x === undefined ? y : y === undefined ? x : (x + y) / 2;
    if (value !== undefined) valid++;
    a[i] = Math.round((value ?? 0) * 2.55);
    a[i + 1] = value === undefined ? 0 : 255;
    a[i + 2] = 0;
    a[i + 3] = 255;
  }

  return valid / (a.length / 4);
}

export function aquaURL(date: string, pass: "Day" | "Night") {
  return (
    "https://gibs.earthdata.nasa.gov/wms/epsg4326/best/wms.cgi?SERVICE=WMS&REQUEST=GetMap&VERSION=1.1.1&LAYERS=MODIS_Aqua_Cloud_Fraction_" +
    pass +
    "&STYLES=&FORMAT=image/png&TRANSPARENT=TRUE&SRS=EPSG:4326&BBOX=-180,-90,180,90&WIDTH=2048&HEIGHT=1024&TIME=" +
    date
  );
}

async function daily(date: string, signal: AbortSignal) {
  const w = 2048,
    h = 1024;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;

  async function load(pass: "Day" | "Night") {
    const res = await fetch(aquaURL(date, pass), {
      signal,
      credentials: "omit",
      referrerPolicy: "no-referrer",
    });
    if (!res.ok) throw Error("Unavailable scene");
    const image = await createImageBitmap(await res.blob());

    try {
      if (image.width !== w || image.height !== h) throw Error("Unexpected dimensions");
      ctx.clearRect(0, 0, w, h);
      ctx.drawImage(image, 0, 0);
      return ctx.getImageData(0, 0, w, h);
    } finally {
      image.close();
    }
  }

  const day = await load("Day"),
    night = await load("Night");
  if (combinePasses(day.data, night.data) < 0.6) throw Error("Incomplete swaths");
  // Soften the sensor grid before the shader adds fine procedural structure.
  const raw = document.createElement("canvas");
  raw.width = w;
  raw.height = h;
  raw.getContext("2d")!.putImageData(day, 0, 0);
  ctx.filter = "blur(0.9px)";
  ctx.drawImage(raw, 0, 0);
  return new T.CanvasTexture(canvas);
}

export async function cloudObservation(date: string, signal: AbortSignal) {
  if (location.protocol !== "file:") {
    const request = new AbortController();
    const cancel = () => request.abort();
    const timer = setTimeout(cancel, 16000);
    signal.addEventListener("abort", cancel, { once: true });

    try {
      return { map: await daily(date, request.signal), date, archived: false };
    } catch (error) {
      if (signal.aborted) throw error;
    } finally {
      clearTimeout(timer);
      signal.removeEventListener("abort", cancel);
    }
  }

  return {
    map: await new T.TextureLoader().loadAsync(textureURL("aqua-20261218")),
    date: archiveDay,
    archived: true,
  };
}

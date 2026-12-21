import countries from "../assets/data/countries.json";
import { rad, sunAt, type Place, type Sample } from "../lib/orbit";

const cities: [string, number, number][] = [
  ["New York", -74, 40.7],
  ["Los Angeles", -118.24, 34.05],
  ["Denver", -105, 39.74],
  ["Chicago", -87.63, 41.88],
  ["Houston", -95.37, 29.76],
  ["Miami", -80.19, 25.76],
  ["Toronto", -79.38, 43.65],
  ["Mexico City", -99.13, 19.43],
  ["Vancouver", -123.12, 49.28],

  ["London", -0.12, 51.5],
  ["Berlin", 13.4, 52.52],
  ["Paris", 2.35, 48.85],
  ["Madrid", -3.7, 40.42],
  ["Rome", 12.5, 41.9],
  ["Oslo", 10.75, 59.9],
  ["Kyiv", 30.52, 50.45],
  ["Moscow", 37.62, 55.75],

  ["Istanbul", 28.98, 41.01],
  ["Tokyo", 139.69, 35.68],
  ["Beijing", 116.4, 39.9],
  ["Shanghai", 121.47, 31.23],
  ["Manila", 120.98, 14.6],
  ["Seoul", 126.98, 37.56],
  ["Singapore", 103.82, 1.35],
  ["Mumbai", 72.88, 19.08],
  ["Delhi", 77.21, 28.61],
  ["Bangkok", 100.5, 13.75],
  ["Jakarta", 106.85, -6.2],
  ["Dubai", 55.27, 25.2],

  ["Cairo", 31.24, 30.04],
  ["Cape Town", 18.42, -33.93],
  ["Lagos", 3.38, 6.52],
  ["Nairobi", 36.82, -1.29],

  ["Sydney", 151.21, -33.87],
  ["Melbourne", 144.96, -37.81],
  ["Auckland", 174.76, -36.85],

  ["São Paulo", -46.63, -23.55],
  ["Buenos Aires", -58.38, -34.6],
  ["Lima", -77, -12],
  ["Bogotá", -74.07, 4.71],
];

const seas: [string, number, number][] = [
  ["NORTH ATLANTIC", -39, 32],
  ["SOUTH ATLANTIC", -16, -24],
  ["PACIFIC OCEAN", -137, -9],
  ["INDIAN OCEAN", 81, -22],
  ["SOUTHERN OCEAN", 0, -59],
  ["ARCTIC OCEAN", 17, 81],
];

export type Box = { left: number; top: number; right: number; bottom: number };

const obstructed = (boxes: Box[], x: number, y: number, w: number, h: number) =>
  boxes.some((box) => x + w > box.left && x - w < box.right && y + h > box.top && y - h < box.bottom);

export function placeCluster(
  x: number,
  y: number,
  r: number,
  w: number,
  h: number,
  used: { x: number; y: number; r: number }[],
  boxes: Box[],
) {
  const margin = r + 4;

  // Keep the geographic anchor whenever possible, then try nearby clear slots.
  for (const radius of [0, 20, 40, 60]) {
    const count = radius ? 12 : 1;

    for (let i = 0; i < count; i++) {
      const a = (i * 2 * Math.PI) / count;
      const px = Math.max(margin, Math.min(w - margin, x + radius * Math.cos(a)));
      const py = Math.max(margin, Math.min(h - margin, y + radius * Math.sin(a)));
      if (!obstructed(boxes, px, py, margin, margin) && !used.some((b) => Math.hypot(px - b.x, py - b.y) < b.r + r))
        return { x: px, y: py };
    }
  }

  return null;
}

type Project = (value: number) => number;

export function names(
  ctx: CanvasRenderingContext2D,
  x: Project,
  y: Project,
  scale: number,
  w: number,
  h: number,
  light: boolean,
  used: { x: number; y: number; r: number }[] = [],
  boxes: Box[] = [],
) {
  function label(name: string, lon: number, lat: number, kind: "sea" | "country" | "city") {
    const px = x(lon),
      anchor = y(lat),
      size = kind === "city" ? 12 : kind === "sea" ? 11 : 12;
    if (px < 0 || px > w || anchor < 0 || anchor > h) return;

    ctx.font = (kind === "country" ? "600 " : "500 ") + size + "px system-ui";
    const r = ctx.measureText(name).width / 2 + 6;
    if (px < r || px > w - r) return;

    const py = (kind === "city" ? [anchor] : [anchor, anchor - 13, anchor + 13]).find(
      (t) =>
        t > 12 &&
        t < h - 12 &&
        !obstructed(boxes, px, t, r, 12) &&
        !used.some((a) => Math.abs(a.x - px) < a.r + r && Math.abs(a.y - t) < 26),
    );
    if (py === undefined) return;
    used.push({ x: px, y: py, r });

    ctx.textAlign = "center";
    ctx.lineJoin = "round";
    ctx.lineWidth = 3;
    ctx.strokeStyle = light ? "#e1eff4bc" : "#021120bb";
    ctx.fillStyle = light ? "#1c3853" : kind === "sea" ? "#a2bfda" : "#eff8ff";
    const ly = py + (kind === "city" ? -6 : 4);
    ctx.strokeText(name, px, ly);
    ctx.fillText(name, px, ly);

    if (kind === "city") {
      ctx.beginPath();
      ctx.arc(px, py, 2.5, 0, 2 * Math.PI);
      ctx.stroke();
      ctx.fill();
    }
  }

  if (scale > 4.2) for (const city of cities) label(...city, "city");
  for (const [name, lon, lat, size] of countries as [string, number, number, number][])
    if (Math.sqrt(size) * scale > 50) label(name, lon, lat, "country");
  for (const sea of seas) label(...sea, "sea");
}

export function shadeMap() {
  const map = document.createElement("canvas"),
    w = 720,
    h = 360;
  map.width = w;
  map.height = h;
  const c = map.getContext("2d")!,
    data = c.createImageData(w, h);
  let key = "";

  return (time: number, bands: boolean) => {
    const value = Math.floor(time / 30000) + "/" + bands;
    if (key === value) return map;
    key = value;
    const [a, b, z] = sunAt(time);
    const line = Array.from(
      { length: w },
      (_, i) => a * Math.cos((i / 2 - 180) * rad) - z * Math.sin((i / 2 - 180) * rad),
    );

    for (let j = 0; j < h; j++) {
      const angle = (90 - j / 2) * rad,
        base = b * Math.sin(angle),
        k = Math.cos(angle);

      for (let i = 0; i < w; i++) {
        const d = base + line[i]! * k,
          idx = (j * w + i) * 4;
        const twilight = bands ? Math.min(1, Math.max(0, -d / 0.309)) : 1;
        const warm = (1 - twilight) ** 3;
        data.data[idx] = 18 + 218 * warm + 42 * Math.sin(twilight * Math.PI);
        data.data[idx + 1] = 29 + 116 * warm + 32 * Math.sin(twilight * Math.PI);
        data.data[idx + 2] = 65 + 30 * warm + 96 * Math.sin(twilight * Math.PI);
        data.data[idx + 3] = d > 0 ? 0 : bands ? 46 + twilight * 100 : 146;
      }
    }

    c.putImageData(data, 0, 0);
    return map;
  };
}

export function horizonLine(point: Sample): Place[] {
  const lat = point.lat * rad,
    lon = point.lon * rad,
    d = Math.acos(6371 / (6371 + point.height));
  return Array.from({ length: 181 }, (_, i) => {
    const b = i * 2 * rad;
    const phi = Math.asin(Math.sin(lat) * Math.cos(d) + Math.cos(lat) * Math.sin(d) * Math.cos(b));
    const lambda =
      lon + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(lat), Math.cos(d) - Math.sin(lat) * Math.sin(phi));
    return { lat: phi / rad, lon: ((lambda / rad + 540) % 360) - 180 };
  });
}

export function trailTint(pt: Sample, mode: string) {
  if (mode === "Solid") return "#77f6d7";
  if (mode === "Altitude") return pt.height < 2000 ? "#69ecde" : pt.height < 30000 ? "#9cb8ff" : "#ffad9d";
  return pt.lit ? "#ffd28a" : "#8897ff";
}

export function interpolate(frame: number, time: number, rate: number) {
  const dt = (time - frame) / 1000;
  return rate && Math.abs(dt) <= Math.max(4, Math.abs(rate) * 0.4) ? dt : 0;
}

// Try both sides of the anchor before moving a label above or below it.
// Reserve the exact footprint for later cluster and geography placement.
export function pinLabel(x: number, y: number, width: number, w: number, h: number, boxes: Box[]) {
  if (x < 0 || x > w || y < 0 || y > h) return;
  const half = width / 2;

  for (const [dx, dy] of [
    [half + 18, 0],
    [-half - 18, 0],
    [0, -27],
    [0, 27],
    [half + 13, -24],
    [-half - 13, 24],
  ] as const) {
    const px = Math.max(half + 6, Math.min(w - half - 6, x + dx));
    const py = y + dy;
    if (py < 13 || py > h - 13 || obstructed(boxes, px, py, half + 4, 10)) continue;
    boxes.push({ left: px - half - 5, right: px + half + 5, top: py - 11, bottom: py + 11 });
    return { x: px, y: py + 4, width };
  }

  return undefined;
}

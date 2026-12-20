import { rad } from "../lib/orbit";
import type { useTracker } from "../stores/tracker";
import { interpolate, placeCluster, names, type Box } from "./mapLayers";

type Projection = {
  w: number;
  h: number;
  x: (lon: number) => number;
  y: (lat: number) => number;
  sx: number;
  sy: number;
  x0: number;
  y0: number;
  light: boolean;
  reserved: Box[];
};
// Reuse scratch buffers on redraw. Click targets always describe the last visible frame.
export function mapMarkers(ctx: CanvasRenderingContext2D, s: ReturnType<typeof useTracker>) {
  const hits: number[] = [];
  const clusterTargets = new Map<number, number[]>();

  const bins = new Map<number, { x: number; y: number; count: number; index: number }>();
  const blocks: { x: number; y: number; r: number }[] = [];

  function paint({ w, h, x, y, sx, sy, x0, y0, light, reserved }: Projection) {
    hits.length = 0;
    clusterTargets.clear();
    blocks.length = 0;
    bins.clear();
    if (s.detail) {
      const px = x(s.detail.lon),
        py = y(s.detail.lat);
      s.focusHint = px < 8 || px > w - 8 || py < 8 || py > h - 8 ? "Out of view" : "";
      blocks.push({ x: px, y: py, r: 28 });
    } else s.focusHint = "";
    if (s.place) blocks.push({ x: x(s.place.lon), y: y(s.place.lat), r: 22 });
    if (s.data && !s.data.slots) {
      const tracked = s.detail ? s.selectedInfo?.index : undefined;
      const dense = s.mask.length > 300,
        size = w > 700 ? 134 : 103;
      const cluster = s.layers.clusters && dense && sx < 11;
      const points = s.data.points,
        vel = s.data.velocity;
      const dt = interpolate(s.data.time, s.time, s.rate);
      ctx.fillStyle = light ? "#142d5ebb" : dense ? (s.detail && !s.focusHint ? "#c8e8fc64" : "#d4ebfb95") : "#c0ffef";
      const r = dense ? 1.15 : 2.8;
      for (const i of s.mask) {
        if (i === tracked) continue;
        const k = i * 3;
        const a = points[k]! + (vel?.[k] ?? 0) * dt,
          b = points[k + 1]! + (vel?.[k + 1] ?? 0) * dt,
          c = points[k + 2]! + (vel?.[k + 2] ?? 0) * dt;
        if (!(a || b || c)) continue;
        const px = x(Math.atan2(-c, a) / rad),
          py = y(Math.atan2(b, Math.hypot(a, c) * 0.993306) / rad);
        if (px < 0 || px > w || py < 0 || py > h) continue;
        if (cluster) {
          const row = Math.floor(py / size);
          const key = Math.floor((px + (row % 2) * size * 0.42) / size) + 10000 * row;
          const cell = bins.get(key) ?? { x: 0, y: 0, count: 0, index: i };
          cell.x += px;
          cell.y += py;
          cell.count++;
          bins.set(key, cell);
        } else {
          hits.push(px, py, i);
          ctx.fillRect(px - r, py - r, r * 2, r * 2);
        }
      }
      for (const bin of bins.values()) {
        const radius = bin.count === 1 ? 3 : Math.min(19, 8 + Math.log2(bin.count));
        const spot = placeCluster(bin.x / bin.count, bin.y / bin.count, radius, w, h, blocks, reserved);
        // Don't discard a satellite if every nearby position is occupied.
        const { x: px, y: py } = spot ?? { x: bin.x / bin.count, y: bin.y / bin.count };
        blocks.push({ x: px, y: py, r: radius + 6 });
        ctx.beginPath();
        ctx.arc(px, py, radius, 0, Math.PI * 2);
        ctx.fillStyle = light ? "#194964eb" : "#0b344bea";
        ctx.fill();
        ctx.lineWidth = 1.1;
        ctx.strokeStyle = "#6ff5dbb5";
        ctx.stroke();
        if (bin.count > 1) {
          ctx.font = "600 11px system-ui";
          ctx.textAlign = "center";
          ctx.fillStyle = "#cffff5";
          ctx.fillText(String(bin.count), px, py + 4);
        }
        const key = -2 - clusterTargets.size;
        if (bin.count > 1)
          clusterTargets.set(key, [(bin.x / bin.count - x0) / sx - 180, 90 - (bin.y / bin.count - y0) / sy]);
        hits.push(px, py, bin.count === 1 ? bin.index : key);
      }
    }
    if (s.detail) blocks.push({ x: x(s.detail.lon), y: y(s.detail.lat), r: 96 });
    if (s.place) blocks.push({ x: x(s.place.lon), y: y(s.place.lat), r: 75 });
    if (s.layers.labels) names(ctx, x, y, sx, w, h, light, blocks, reserved);
  }
  return { paint, hits, clusterTargets };
}

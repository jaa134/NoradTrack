import { rad } from "../lib/orbit";
import type { useTracker } from "../stores/tracker";
import { placeCluster, names, type Box } from "./mapLayers";
import { frameOffsetSeconds } from "./orbitSamples";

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

  type Bin = { x: number; y: number; count: number; index: number };
  const bins = new Map<number, Bin>();
  const blocks: { x: number; y: number; r: number }[] = [];

  function paint({ w, h, x, y, sx, sy, x0, y0, light, reserved }: Projection) {
    hits.length = 0;
    clusterTargets.clear();
    blocks.length = 0;
    bins.clear();
    if (s.detail) {
      const px = x(s.detail.lon),
        py = y(s.detail.lat);
      // A pin on the date line can still be visible with part of its ring clipped.
      s.focusHint = px < 0 || px > w || py < 0 || py > h ? "Out of view" : "";
      blocks.push({ x: px, y: py, r: 28 });
    } else s.focusHint = "";
    if (s.place) blocks.push({ x: x(s.place.lon), y: y(s.place.lat), r: 22 });

    if (s.data && !s.data.slots) {
      const tracked = s.detail ? s.selectedInfo?.index : undefined;
      const dense = s.mask.length > 300;
      const blend = s.layers.clusters && dense ? Math.max(0, Math.min(1, (12 - sx) / 4)) : 0;

      // Anchor bands to the Earth. Wider cells near the poles keep the
      // clusters stable while panning across the equirectangular projection.
      const rows = Math.max(2, Math.round((180 * sy) / (w > 700 ? 112 : 95)));
      const bands = blend
        ? Array.from({ length: rows }, (_, row) => {
            const latitude = Math.PI * ((row + 0.5) / rows - 0.5);
            return { columns: Math.round(2 * rows * (0.58 + 0.46 * Math.cos(latitude))), offset: (row * 0.618) % 1 };
          })
        : [];

      const points = s.data.points,
        vel = s.data.velocity;
      const dt = frameOffsetSeconds(s.data.time, s.time, s.rate);

      ctx.fillStyle = light ? "#142d5ebb" : dense ? (s.detail && !s.focusHint ? "#c8e8fc64" : "#d4ebfb95") : "#c0ffef";
      const r = dense ? 1.15 : 2.8;
      ctx.globalAlpha = 1 - blend;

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

        if (blend) {
          // Offset the boundaries by longitude so dense latitude bands do
          // not collapse into straight rows. Markers use the actual centroid.
          const longitude = ((px - x0) / sx) * rad;
          const offset = 0.48 * Math.sin(longitude * 2) + 0.23 * Math.sin(longitude * 5);
          const row = Math.max(0, Math.min(rows - 1, Math.floor(((py - y0) * rows) / (sy * 180) + offset)));
          const band = bands[row]!;
          const key = Math.floor(((px - x0) * band.columns) / (sx * 360) + band.offset) + 10000 * row;
          const cell = bins.get(key) ?? { x: 0, y: 0, count: 0, index: i };

          cell.x += px;
          cell.y += py;
          cell.count++;
          bins.set(key, cell);
        }

        if (blend < 0.5) hits.push(px, py, i);

        if (blend < 1) {
          ctx.fillRect(px - r, py - r, r * 2, r * 2);
        }
      }

      ctx.globalAlpha = blend;
      const placed: { px: number; py: number; bin: Bin }[] = [];
      const crowded: Bin[] = [];
      // Bubbles must stay inside the clipped part of the world, even when zoomed out.
      const bounds = [
        ...reserved,
        { left: 0, top: 0, right: w, bottom: y0 },
        { left: 0, top: y0 + 180 * sy, right: w, bottom: h },
        { left: 0, top: 0, right: x0, bottom: h },
        { left: x0 + 360 * sx, top: 0, right: w, bottom: h },
      ];

      for (const bin of bins.values()) {
        const cx = bin.x / bin.count,
          cy = bin.y / bin.count;
        const spot = placeCluster(cx, cy, 19, w, h, blocks, bounds);

        if (!spot) {
          crowded.push(bin);
          continue;
        }

        placed.push({ px: spot.x, py: spot.y, bin });
        blocks.push({ x: spot.x, y: spot.y, r: 28 });
      }

      // Merge crowded bins only after all clear anchors are known.
      for (const bin of crowded) {
        const cx = bin.x / bin.count,
          cy = bin.y / bin.count;

        if (!placed.length) {
          // A single bin may be entirely underneath the map controls.
          const spot = placeCluster(w / 2, h / 2, 19, w, h, blocks, bounds);

          if (spot) {
            placed.push({ px: spot.x, py: spot.y, bin });
            blocks.push({ ...spot, r: 28 });
          }

          continue;
        }

        const distance = (p: (typeof placed)[number]) => Math.hypot(p.px - cx, p.py - cy);
        const closest = placed.reduce((a, b) => (distance(a) < distance(b) ? a : b)).bin;
        closest.count += bin.count;
        closest.x += bin.x;
        closest.y += bin.y;
      }

      for (const { px, py, bin } of placed) {
        const radius = (bin.count === 1 ? 3 : Math.min(19, 8 + Math.log2(bin.count))) * (0.65 + 0.35 * blend);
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

        if (blend < 0.5) continue;
        const key = -2 - clusterTargets.size;
        if (bin.count > 1)
          clusterTargets.set(key, [(bin.x / bin.count - x0) / sx - 180, 90 - (bin.y / bin.count - y0) / sy]);
        hits.push(px, py, bin.count === 1 ? bin.index : key);
      }

      ctx.globalAlpha = 1;
    }

    if (s.layers.labels) names(ctx, x, y, sx, w, h, light, blocks, reserved);
  }

  return { paint, hits, clusterTargets };
}

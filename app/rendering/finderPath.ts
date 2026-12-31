import type { Surface } from "../composables/useCanvas";
import type { Pass, Sample } from "../lib/orbit";
import type { viewProjection } from "../lib/pointing";
import { skySegment } from "../lib/horizon";
import { direction } from "../lib/sky";

type Locate = ReturnType<typeof viewProjection>["locate"];
type Position = Pick<ReturnType<Locate>, "x" | "y" | "z">;
type PathSample = ReturnType<typeof finderPath>[number];

// Convert bearings once per prediction, not on each compass reading.
export function finderPath(arc: Sample[], pass: Pass | null) {
  return skySegment(arc, pass).map(({ time, az, el }) => ({
    time,
    vector: el >= 0 ? direction(az, el) : null,
  }));
}

function project(sample: PathSample, locate: Locate): Position | null {
  // Break the path at the horizon and behind the camera before splitting it.
  const point = sample.vector && locate(sample.vector);
  return point && point.z > 0.01 ? point : null;
}

// Perspective can put a sample thousands of pixels past the edge. Clip each
// segment before stroking so those coordinates never enter the dashed path.
function traceSegment({ ctx, w, h }: Surface, a: Position, b: Position, connected: boolean) {
  let enter = 0;
  let exit = 1;

  function clipAxis(start: number, end: number, size: number) {
    if ((start < 0 && end < 0) || (start > size && end > size)) return false;

    if (start < 0 || start > size) {
      const edge = start < 0 ? 0 : size;
      enter = Math.max(enter, (edge - start) / (end - start));
    }

    if (end < 0 || end > size) {
      const edge = end < 0 ? 0 : size;
      exit = Math.min(exit, (edge - start) / (end - start));
    }

    return enter < exit;
  }

  if (!clipAxis(a.x, b.x, w) || !clipAxis(a.y, b.y, h)) return false;

  const dx = b.x - a.x;
  const dy = b.y - a.y;

  // Re-enter with a fresh subpath so we don't draw along the frame edge.
  if (!connected || enter > 0) ctx.moveTo(a.x + enter * dx, a.y + enter * dy);
  if (exit < 1) ctx.lineTo(a.x + exit * dx, a.y + exit * dy);
  else ctx.lineTo(b.x, b.y);

  return true;
}

// Weight each projected point by its camera depth. This is equivalent to
// interpolating the 3D directions before projecting, including across north.
function splitPoint(a: Position | null, b: Position | null, fraction: number): Position | null {
  if (!a || !b) return null;

  const z = a.z * (1 - fraction) + b.z * fraction;
  const weight = (b.z * fraction) / z;
  return { x: a.x + (b.x - a.x) * weight, y: a.y + (b.y - a.y) * weight, z };
}

function strokePath(ctx: CanvasRenderingContext2D, future: boolean) {
  ctx.setLineDash(future ? [7, 7] : []);
  ctx.lineWidth = 4;
  ctx.strokeStyle = "#03152699";
  ctx.stroke();

  ctx.lineWidth = 2;
  ctx.strokeStyle = future ? "#b1ffec" : "#58e9c9";
  ctx.stroke();
}

export function drawFinderPath(
  frame: Surface,
  path: PathSample[],
  locate: Locate,
  time: number,
  marker: Position | null,
) {
  if (path.length < 2) return;

  const first = path[0]!;
  let previous = project(first, locate);
  let connected = false;
  let hasSegments = false;

  function add(next: Position | null) {
    connected = previous && next ? traceSegment(frame, previous, next, connected) : false;
    if (connected) hasSegments = true;
    previous = next;
  }

  const { ctx } = frame;
  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.shadowBlur = 0;
  ctx.beginPath();

  // A single stroke per section keeps the dash spacing continuous across samples.
  let future = first.time > time;

  for (let i = 1; i < path.length; i++) {
    const sample = path[i]!;
    const next = project(sample, locate);

    if (!future && sample.time > time) {
      const start = path[i - 1]!.time;

      if (start < time) {
        const fraction = (time - start) / (sample.time - start);
        add(marker ?? splitPoint(previous, next, fraction));
      }

      if (hasSegments) strokePath(ctx, false);
      ctx.beginPath();
      connected = false;
      hasSegments = false;
      future = true;
    }

    add(next);
  }

  if (hasSegments) strokePath(ctx, future);
  ctx.restore();
}

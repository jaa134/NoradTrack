import type { Pass, Sample } from "../lib/orbit";
import type { viewProjection } from "../lib/pointing";
import { skySegment } from "../lib/horizon";
import { direction } from "../lib/sky";

type Locate = ReturnType<typeof viewProjection>["locate"];
type Position = Pick<ReturnType<Locate>, "x" | "y" | "z">;

// Convert bearings once per prediction, not on each compass reading.
export function finderPath(arc: Sample[], pass: Pass | null) {
  return skySegment(arc, pass).map(({ time, az, el }) => ({
    time,
    vector: el >= 0 ? direction(az, el) : null,
  }));
}

export function drawFinderPath(
  ctx: CanvasRenderingContext2D,
  path: ReturnType<typeof finderPath>,
  locate: Locate,
  time: number,
  marker: Position | null,
) {
  if (path.length < 2) return;
  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.shadowBlur = 0;

  let connected = false;

  function add(point: Position | null) {
    // Break at the horizon or behind the camera. Joining those samples
    // would draw a spurious line across the phone as the user turns.
    if (!point || point.z <= 0.01) {
      connected = false;
      return;
    }

    if (connected) ctx.lineTo(point.x, point.y);
    else ctx.moveTo(point.x, point.y);
    connected = true;
  }

  function stroke(future: boolean) {
    ctx.setLineDash(future ? [7, 7] : []);
    ctx.lineWidth = 4;
    ctx.strokeStyle = "#03152699";
    ctx.stroke();
    ctx.lineWidth = 2;
    ctx.strokeStyle = future ? "#b1ffec" : "#58e9c9";
    ctx.stroke();
  }

  // A single stroke per section keeps the dash spacing continuous across samples.
  let future = path[0]!.time > time;
  ctx.beginPath();

  for (const sample of path) {
    if (!future && sample.time > time) {
      add(marker);
      stroke(false);
      ctx.beginPath();
      connected = false;
      add(marker);
      future = true;
    }

    add(sample.vector && locate(sample.vector));
  }

  stroke(future);
  ctx.restore();
}

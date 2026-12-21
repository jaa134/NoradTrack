import { rad, type Sample, type Pass } from "./orbit";

export function wrap(degrees: number) {
  return ((degrees % 360) + 360) % 360;
}

export function relative(az: number, center: number) {
  return wrap(az - center + 180) - 180;
}

export function frameSky(width: number, height: number, center: number, top: number, bottom: number) {
  const span = Math.max(115, Math.min(225, (width / height) * 115));
  const x = (az: number) => width * (0.5 + relative(az, center) / span);
  const y = (el: number) => bottom - ((bottom - top) * el) / 90;
  return { span, x, y };
}

export function skySegment(arc: Sample[], pass: Pass | null) {
  if (!pass) return arc;
  // Preserve exact refined light and elevation crossings, even for a pass
  // that ends in eclipse while the satellite is still above the horizon.
  const { start, peak, end } = pass;
  const times = arc.filter((p) => p.time > start.time && p.time < end.time);
  if (arc[0] && arc[0].time <= start.time) times.unshift(start);
  if (arc.at(-1) && arc.at(-1)!.time >= end.time) times.push(end);
  if (arc[0] && arc[0].time <= peak.time && arc.at(-1)!.time >= peak.time) times.push(peak);
  return times.sort((a, b) => a.time - b.time);
}

// An upward-looking chart reverses the horizontal compass axis.
export function overheadPoint(az: number, el: number, orientation: number, radius: number) {
  const r = radius * (1 - el / 90),
    a = (az - orientation) * rad;
  return [-r * Math.sin(a), -r * Math.cos(a)] as const;
}

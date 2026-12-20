import {
  dot,
  normal,
  observerPosition,
  sunFraction,
  rad,
  sample,
  sunAt,
  type Place,
  type RecordEntry,
  type Pass,
  type XYZ,
} from "./orbit";
import { hour } from "./passes";

export type Sighting = Pass & { train?: number[] };
export type Rise = { time: number; az: number };
export function solarHeight(place: Place, time: number) {
  return Math.asin(Math.max(-1, Math.min(1, dot(normal(place), sunAt(time))))) / rad;
}
// Find the current or next continuous interval of civil darkness in the next day.
// This works across date boundaries and in continuous daylight or darkness.
export function nightWindow(place: Place, now: number) {
  const dark = (t: number) => solarHeight(place, t) <= -6;
  let start: number | null = dark(now) ? now : null;
  const tick = 5 * 60000;
  for (let t = now + tick; t <= now + 24 * hour; t += tick) {
    if (dark(t) === (start !== null)) continue;
    let a = t - tick,
      b = t;
    while (b - a > 1000) {
      const mid = Math.round((a + b) / 2);
      if (dark(mid) === (start !== null)) a = mid;
      else b = mid;
    }
    if (start === null) start = b;
    else return { start, end: b };
  }
  return start === null ? null : { start, end: now + 24 * hour };
}
export function nextRise(entry: RecordEntry, place: Place, now: number): Rise | null {
  let below = false;
  for (let t = now; t <= now + 24 * hour; t += 30000) {
    const pt = sample(entry.sat, t, place);
    if (!pt) {
      below = false;
      continue;
    }
    if (pt.el < 0) {
      below = true;
      continue;
    }
    if (!below) continue;
    let a = t - 30000,
      b = t,
      az = pt.az;
    while (b - a > 500) {
      const mid = Math.round((a + b) / 2);
      const p = sample(entry.sat, mid, place);
      if (p && p.el >= 0) {
        b = mid;
        az = p.az;
      } else a = mid;
    }
    return { time: b, az };
  }
  return null;
}
export function assess(p: Sighting, place: Place) {
  const { peak } = p;
  const n = observerPosition(place);
  const observer = peak.p.map((v, i) => n[i]! - v) as XYZ;
  const sun = sunAt(peak.time);
  const cos = Math.min(1, Math.max(-1, dot(observer, sun) / Math.hypot(...observer)));
  // Relative brightness under a diffuse reflection model.
  const alpha = Math.acos(cos);
  const phase = (sunFraction(peak.p, sun) * (Math.sin(alpha) + (Math.PI - alpha) * cos)) / Math.PI;
  const area = p.id === 25544 ? 24 : p.id === 48274 ? 12 : p.id === 20580 ? 4 : 1;
  const brightness = area * phase * (1000 / Math.max(peak.range, 1)) ** 2 * Math.sqrt(Math.sin(peak.el * rad));

  const duration = (p.end.time - p.start.time) / 1000;
  const score =
    (peak.el / 90) * 36 +
    Math.min(1, duration / 300) * 16 +
    Math.min(1, Math.max(0, (-solarHeight(place, peak.time) - 6) / 10)) * 16 +
    Math.min(1, Math.log(1 + brightness) * 0.6) * 32;
  // Assumed reference magnitudes at 1,000 km and quarter phase. Actual
  // attitude and reflectivity are unknown, particularly for generic objects.
  const reference = p.id === 25544 ? -1.3 : p.id === 48274 ? 0 : p.id === 20580 ? 1.5 : 5.5;
  const magnitude =
    reference -
    2.5 * Math.log10(Math.max(0.00001, Math.PI * phase * (1000 / Math.max(1, peak.range)) ** 2)) +
    0.18 * (1 / Math.max(0.08, Math.sin(peak.el * rad)) - 1);
  const light = magnitude < 1 ? "Bright" : magnitude < 4 ? "Moderate" : "Faint";
  return { light, score, duration, magnitude };
}
const gap = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180);
export function trains(passes: Pass[]) {
  const sorted = passes.filter((p) => p.visible).sort((a, b) => a.peak.time - b.peak.time);
  const found: Sighting[] = [];
  for (let i = 0; i < sorted.length;) {
    const group = [sorted[i++]!];
    while (i < sorted.length) {
      const a = group.at(-1)!,
        b = sorted[i]!;
      if (
        b.peak.time - a.peak.time > 45000 ||
        gap(a.start.az, b.start.az) > 25 ||
        gap(a.end.az, b.end.az) > 25 ||
        Math.abs(a.peak.el - b.peak.el) > 12 ||
        group.some((g) => g.id === b.id)
      )
        break;
      group.push(b);
      i++;
    }
    if (group.length >= 3) found.push({ ...group[0]!, train: group.map((p) => p.id) });
  }
  return found;
}
export function recentLaunches(index: Map<number, RecordEntry>) {
  const groups = new Map<string, RecordEntry[]>();
  for (const entry of index.values()) {
    if (!entry.info.name.startsWith("STARLINK")) continue;
    const key = entry.info.code.match(/^\d{4}-\d{3}/)?.[0];
    if (!key) continue;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(entry);
  }
  return Array.from(groups.keys())
    .sort()
    .reverse()
    .filter((k) => groups.get(k)!.length >= 3)
    .slice(0, 3)
    .map((k) => groups.get(k)!);
}
export function clock(t: number) {
  return new Date(t).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}
export function countdown(ms: number) {
  if (ms <= 0) return "In progress";
  const sec = Math.ceil(ms / 1000),
    h = Math.floor(sec / 3600),
    m = Math.floor(sec / 60) % 60;
  return (h ? h + "h " : "") + m + "m " + String(sec % 60).padStart(2, "0") + "s";
}
export function calendarFile(p: Pass, name: string, now: number) {
  const stamp = (t: number) =>
    new Date(t)
      .toISOString()
      .replace(/[-:]/g, "")
      .replace(/\.\d{3}/, "");
  const safe = name.replace(/[\r\n,;\\]/g, " ").slice(0, 42);
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//NoradTrack//Sky//EN",
    "BEGIN:VEVENT",
    "UID:" + p.id + "-" + p.start.time + "@noradtrack",
    "DTSTAMP:" + stamp(now),
    "DTSTART:" + stamp(p.start.time),
    "DTEND:" + stamp(p.end.time),
    "SUMMARY:Watch " + safe,
    "DESCRIPTION:Start at " + Math.round(p.start.az) + " deg azimuth. Peak " + Math.round(p.peak.el) + " deg up.",
    "BEGIN:VALARM",
    "TRIGGER:-PT10M",
    "ACTION:DISPLAY",
    "DESCRIPTION:Satellite pass in 10 minutes",
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
    "",
  ].join("\r\n");
}

export const endLabel = (pass: Pass) =>
  ({
    shadow: "Enters Earth’s shadow",
    light: "Sky becomes too bright",
    elevation: "Drops below your elevation limit",
    limit: "Forecast ends",
  })[pass.endReason ?? "limit"];

// Preserve the exact pass chosen in Tonight, even across an earlier daylight rise.
export function viewingTarget(passes: Pass[], chosen: Pass | null, id: number, now: number) {
  if (chosen?.id === id && chosen.visible && chosen.end.time > now) return chosen;
  return passes.find((p) => p.id === id && p.visible && p.end.time > now) ?? null;
}

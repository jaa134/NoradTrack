import { dot, normal, rad, sample, sunAt, type Pass, type Place, type RecordEntry, type Sample } from "./orbit";
export const hour = 3600000;
export const defaultElevation = 10;
export function opticallyPossible(s: Sample, place: Place, threshold = defaultElevation) {
  return s.height < 2000 && s.el >= threshold && s.lit && dot(normal(place), sunAt(s.time)) <= Math.sin(-6 * rad);
}
// Find chronological crossings. Bearings are circular, so extrema are not endpoints.
export function* passSearch(
  record: RecordEntry,
  place: Place,
  from: number,
  duration = 24 * hour,
  threshold = defaultElevation,
): Generator<void, Pass[]> {
  const results: Pass[] = [];
  const step = 15000;
  const at = (t: number) => sample(record.sat, Math.round(t), place);
  const high = (s: Sample) => s.el >= threshold;
  const visible = (s: Sample) => opticallyPossible(s, place, threshold);
  const boundary = (a: Sample, b: Sample, predicate: (s: Sample) => boolean) => {
    const left = predicate(a);
    while (b.time - a.time > 50) {
      const m = at((a.time + b.time) / 2);
      if (!m) break;
      if (predicate(m) === left) a = m;
      else b = m;
    }
    return left ? a : b;
  };
  function endReason(end: Sample): Pass["endReason"] {
    if (end.time >= from + duration - 500) return "limit";
    const next = at(end.time + 150);
    if (next && end.lit && !next.lit) return "shadow";
    if (next && !high(next)) return "elevation";
    if (next && visible(end) && !visible(next)) return "light";
    return "limit";
  }
  function best(start: Sample, end: Sample) {
    let a = start.time,
      b = end.time;
    let peak = start.el > end.el ? start : end;
    while (b - a > 250) {
      const l = at(a + (b - a) / 3),
        r = at(b - (b - a) / 3);
      if (!l || !r) break;
      if (l.el > peak.el) peak = l;
      if (r.el > peak.el) peak = r;
      if (l.el < r.el) a = l.time;
      else b = r.time;
    }
    return peak;
  }
  let prev: Sample | null = null,
    start: Sample | null = null,
    litStart: Sample | null = null;
  let windows: { start: Sample; end: Sample }[] = [];
  // Narrow the sample interval around grazing passes and transitions between
  // daylight, twilight and shadow. Yield periodically for superseding requests.
  function* scan() {
    let previous: Sample | null = null;
    for (let t = from; ; t = Math.min(t + step, from + duration)) {
      const current = at(t);
      if (
        previous &&
        current &&
        Math.max(previous.el, current.el) > threshold - 2 &&
        (high(previous) !== high(current) ||
          !high(current) ||
          previous.lit !== current.lit ||
          visible(previous) !== visible(current) ||
          Math.min(previous.el, current.el) < threshold + 1)
      ) {
        for (let m = previous.time + 1000; m < t; m += 1000) yield at(m);
      }
      yield current;
      previous = current;
      if (t >= from + duration) break;
    }
  }
  let count = 0;
  for (const cur of scan()) {
    if (++count % 2048 === 0) yield;
    const done = !!cur && cur.time >= from + duration;
    if (!cur) {
      prev = null;
      start = null;
      litStart = null;
      windows = [];
      continue;
    }
    if (!start && high(cur)) start = prev ? boundary(prev, cur, high) : cur;
    if (start) {
      if (!litStart && visible(cur)) litStart = prev ? boundary(prev, cur, visible) : cur;
      if (litStart && (!visible(cur) || done)) {
        const end = prev && !visible(cur) ? boundary(prev, cur, visible) : cur;
        if (end.time - litStart.time >= 1000) windows.push({ start: litStart, end });
        litStart = null;
      }
      if (!high(cur) || done) {
        const end = prev && !high(cur) ? boundary(prev, cur, high) : cur;
        const segments = windows.length ? windows : [{ start, end }];
        for (const seg of segments) {
          if (seg.end.time > seg.start.time)
            results.push({
              id: record.info.id,
              ...seg,
              peak: best(seg.start, seg.end),
              visible: windows.length > 0,
              endReason: endReason(seg.end),
            });
        }
        start = null;
        litStart = null;
        windows = [];
      }
    }
    prev = cur;
  }
  return results;
}

export function findPasses(...args: Parameters<typeof passSearch>): Pass[] {
  const search = passSearch(...args);
  for (;;) {
    const step = search.next();
    if (step.done) return step.value;
  }
}

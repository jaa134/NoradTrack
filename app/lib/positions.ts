import { frame, sample, type RecordEntry, type Frame, type Place } from "./orbit";

// Interpolate between propagated snapshots at live speed. Keep the two endpoint
// buffers in the worker. Only transfer the temporary display arrays to the UI.
export function positionStream() {
  let a: Frame | undefined,
    b: Frame | undefined,
    revision = -1;
  return (
    records: RecordEntry[],
    time: number,
    id: number,
    place: Place | null,
    indices: number[] | undefined,
    version: number,
    entry: RecordEntry | undefined,
  ) => {
    const step = 3000;
    const start = Math.floor(time / step) * step;
    if (revision !== version || a?.time !== start || !b) {
      const rolling = revision === version && b?.time === start;
      const spare = rolling ? a?.points : b?.points;
      a = rolling ? b! : frame(records, start, 0, null, indices, false, a?.points);
      b = frame(records, start + step, 0, null, indices, false, spare);
      revision = version;
    }
    const points = new Float32Array(a.points.length),
      velocity = new Float32Array(points.length);
    const phase = (time - start) / step;
    for (let i = 0; i < points.length; i += 3) {
      const validA = a.points[i] || a.points[i + 1] || a.points[i + 2];
      const validB = b.points[i] || b.points[i + 1] || b.points[i + 2];
      if (!validA || !validB) continue;
      for (let k = i; k < i + 3; k++) {
        const delta = b.points[k]! - a.points[k]!;
        points[k] = a.points[k]! + phase * delta;
        velocity[k] = (delta * 1000) / step;
      }
    }
    return {
      time,
      id,
      points,
      velocity,
      count: a.count,
      detail: entry ? sample(entry.sat, time, place) : null,
      partial: !!indices,
    } as Frame;
  };
}

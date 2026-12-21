import { sample, type Pass, type Place, type RecordEntry } from "../../app/lib/orbit";
import { hour, passSearch } from "../../app/lib/passes";

// Tests can exhaust the same search that the prediction worker runs in batches.
export function findPasses(...args: Parameters<typeof passSearch>): Pass[] {
  const search = passSearch(...args);

  for (;;) {
    const step = search.next();
    if (step.done) return step.value;
  }
}

// Find the next horizon crossing independently of the visibility filters.
export function nextRise(entry: RecordEntry, place: Place, now: number): { time: number; az: number } | null {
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

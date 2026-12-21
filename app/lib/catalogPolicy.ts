import type { ObjectInfo } from "./orbit";

const hourMs = 60 * 60_000;
export const dayMs = 24 * hourMs;

export const catalogLimits = {
  minimum: 1000,
  retention: 0.9,
  rollbackMs: 6 * hourMs,
  staleDays: 3,
  refreshMs: 2 * hourMs,
  fetchMs: 15000,
  parseMs: 20000,
  retryMs: 30000,
  maxRetryMs: 15 * 60_000,
} as const;

export type CatalogStamp = { epoch: number; count: number };

export function catalogStamp(rows: ObjectInfo[], previous?: CatalogStamp | null): CatalogStamp {
  const epochs = rows.map((row) => row.epoch).sort((a, b) => a - b);
  const epoch = epochs[Math.floor(epochs.length / 2)];
  if (
    !epoch ||
    rows.length < catalogLimits.minimum ||
    (previous &&
      (rows.length < previous.count * catalogLimits.retention || epoch < previous.epoch - catalogLimits.rollbackMs))
  )
    throw new Error("Incomplete or older catalog");
  return { epoch, count: rows.length };
}

export function staleOrbit(epoch: number, now: number) {
  return epoch > 0 && now - epoch > catalogLimits.staleDays * dayMs;
}

export function distantPreview(now: number, time: number) {
  return Math.abs(time - now) > catalogLimits.staleDays * dayMs;
}

// Cache only the validated public CSV, never the observer or predictions.
const key = "/data/active.csv";
const cacheName = "noradtrack.orbits.v1";

export async function readSnapshot() {
  try {
    if (location.protocol === "file:") return;
    const response = await (await caches.open(cacheName)).match(key);
    if (!response) return;
    const epoch = Number(response.headers.get("X-Orbit-Epoch"));
    const count = Number(response.headers.get("X-Orbit-Count"));
    if (epoch > 0 && count >= catalogLimits.minimum) return { text: await response.text(), epoch, count };
  } catch {
    /* Browser storage can be unavailable. */
  }

  return undefined;
}

export async function saveSnapshot(text: string, stamp: CatalogStamp) {
  try {
    if (location.protocol === "file:") return;
    const store = await caches.open(cacheName);

    await store.put(
      key,
      new Response(text, {
        headers: {
          "Content-Type": "text/csv",
          "X-Orbit-Epoch": String(stamp.epoch),
          "X-Orbit-Count": String(stamp.count),
        },
      }),
    );
  } catch {
    /* Tracking still works without persistent storage. */
  }
}

export async function downloadCatalog(signal: AbortSignal) {
  const snapshot = (globalThis as { snapshotCSV?: string }).snapshotCSV;
  if (snapshot && location.protocol === "file:") return snapshot;
  const res = await fetch(key, { cache: "no-cache", signal });
  if (!res.ok) throw new Error("Catalog unavailable");
  return res.text();
}

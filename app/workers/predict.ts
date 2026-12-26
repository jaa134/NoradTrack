import { passSearch, hour } from "../lib/passes";
import { recentLaunches, trains } from "../lib/planner";
import type { Pass, RecordEntry } from "../lib/orbit";

import type { PredictionRequest, PredictionReply } from "../types/workers";

const send = (message: PredictionReply) => self.postMessage(message);
const bucketMs = 10 * 60_000;
const cacheLimit = 384;
const cache = new Map<string, Pass[]>();
const index = new Map<number, RecordEntry>();

let last = "",
  current = 0;

const yieldTask = () => new Promise((resolve) => setTimeout(resolve, 0));

// Cache by observer and threshold across day ranges. Yield even mid-object.
self.onmessage = async ({ data }: MessageEvent<PredictionRequest>) => {
  const request = (current = data.request);

  if (data.type === "cancel") {
    if (data.forget) {
      cache.clear();
      last = "";
    }

    return;
  }

  try {
    const { time, ids, minimum, days, place } = data;
    for (const row of data.rows) index.set(row.info.id, row);
    const from = Math.floor(time / bucketMs) * bucketMs;
    const key = [from, place.lat, place.lon, place.elevation ?? 0, minimum].join("/");

    if (key !== last) {
      cache.clear();
      last = key;
    }

    const until = time + days * 24 * hour;
    // Only Finder searches backward for the selected satellite. Include the
    // start of long passes even when the forecast refreshes mid-sighting.
    const lookback = data.finder ? hour : 0;
    let lastYield = performance.now();

    const lookup = async (id: number) => {
      const k = [days, id, lookback].join("/");

      if (!cache.has(k)) {
        const row = index.get(id);
        if (!row) return [];
        const search = passSearch(row, place, from - lookback, days * 24 * hour + bucketMs + lookback, minimum);

        for (;;) {
          const step = search.next();

          if (step.done) {
            if (cache.size >= cacheLimit) cache.delete(cache.keys().next().value!);
            cache.set(k, step.value);
            break;
          }

          if (performance.now() - lastYield > 20) {
            await yieldTask();
            if (current !== request) return [];
            lastYield = performance.now();
          }
        }
      }

      return cache.get(k)!.filter((p) => p.end.time > time && p.start.time < until);
    };

    const passes: Pass[] = [];
    const ordered = () => passes.sort((a, b) => a.start.time - b.start.time);
    let checkpoint = performance.now();

    for (const id of ids) {
      passes.push(...(await lookup(id)));
      if (current !== request) return;

      if (performance.now() - checkpoint > 45) {
        send({ type: "passes", request, passes: ordered(), pending: true });
        await yieldTask();
        if (current !== request) return;
        checkpoint = performance.now();
      }
    }

    send({ type: "passes", request, passes: ordered(), pending: data.trains, checking: data.trains });
    if (!data.trains) return;
    const clusters = [];

    for (const group of recentLaunches(index)) {
      const paths: Pass[] = [];

      for (const entry of group) {
        paths.push(...(await lookup(entry.info.id)));
        if (current !== request) return;

        if (performance.now() - checkpoint > 32) {
          await yieldTask();
          if (current !== request) return;
          checkpoint = performance.now();
        }
      }

      clusters.push(...trains(paths));
    }

    send({ type: "passes", request, passes, clusters });
  } catch (error) {
    if (current === request) send({ type: "error", request, message: String(error) });
  }
};

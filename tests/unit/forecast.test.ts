import { readFileSync } from "node:fs";
import { effectScope, nextTick, ref } from "vue";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parseCatalog, type Place } from "../../app/lib/orbit";
import { countdown, recentLaunches } from "../../app/lib/planner";
import type { Mode, Panel } from "../../app/stores/tracker";
import { forecasts, type TargetProvider } from "../../app/tracking/forecast";
import { WorkerStub } from "../fixtures/worker";
import { findPasses } from "../fixtures/passes";

const station = parseCatalog(readFileSync(new URL("../fixtures/denver.csv", import.meta.url), "utf8"))[0]!;
const id = station.info.id;
const denver = { lat: 39.75, lon: -105 };
const instant = Date.parse("2026-12-19T20:05Z");
const passes = findPasses(station, denver, instant);

function planner() {
  const inputs = {
    panel: ref<Panel>("Passes"),
    mode: ref<Mode>("Globe"),
    finder: ref(false),
    selected: ref(id),
    saved: ref([25544, id, 12345]),
    place: ref<Place | null>(denver),
    now: ref(instant),
  };
  const scope = effectScope();
  const { state, replace } = scope.run(() => forecasts(inputs))!;
  const supply = vi.fn<TargetProvider>();
  replace(supply);
  return { ...inputs, ...state, supply, replace, worker: WorkerStub.instances[0]!, scope };
}

describe("forecast coordination", () => {
  let p: ReturnType<typeof planner>;

  beforeEach(() => {
    WorkerStub.install();
    p = planner();
  });

  afterEach(() => {
    p.scope.stop();
    p.replace();
    vi.unstubAllGlobals();
  });

  it("deduplicates targets, requests trains once and reuses known records for a week", async () => {
    const [ids, trains, send] = p.supply.mock.calls[0]!;
    expect(ids).toContain(12345);
    expect(ids.filter((x) => x === id)).toHaveLength(1);
    expect(trains).toBe(true);
    send([station]);
    expect(p.worker.last).toMatchObject({ minimum: 10, days: 1, place: denver, trains: true });
    p.days.value = 7;
    await nextTick();
    const [pending, launches, sendMore] = p.supply.mock.calls[1]!;
    expect(pending).not.toContain(id);
    expect(launches).toBe(false);
    sendMore([]);
    expect(p.worker.last).toMatchObject({ days: 7, trains: false });
  });

  it("ignores stale providers and results after the observer changes", async () => {
    const first = p.supply.mock.calls[0]![2];
    const request = p.worker.last.request;
    p.place.value = { lat: 0, lon: 0 };
    await nextTick();
    first([station]);
    expect(p.worker.last.type).toBe("cancel");
    p.worker.reply({ type: "passes", request, passes });
    expect(p.passes.value).toHaveLength(0);
    p.supply.mock.calls[1]![2]([station]);
    expect(p.worker.last.place).toEqual({ lat: 0, lon: 0 });
    p.worker.reply({ type: "passes", request: p.worker.last.request, passes: [] });
    expect(p.calculating.value).toBe(false);
  });

  it("cancels work on close and forgets cached passes when the observer is cleared", async () => {
    p.supply.mock.calls[0]![2]([station]);
    const request = p.worker.last.request;
    p.worker.reply({ type: "passes", request, passes, pending: true, checking: true });
    expect(p.checking.value).toBe(true);
    p.panel.value = null;
    await nextTick();
    expect(p.worker.last).toMatchObject({ type: "cancel", forget: false });
    p.place.value = null;
    await nextTick();
    expect(p.worker.last).toMatchObject({ type: "cancel", forget: true });
    p.worker.reply({ type: "passes", request, passes });
    expect(p.passes.value).toHaveLength(0);
    expect(p.calculating.value).toBe(false);
    expect(p.checking.value).toBe(false);
  });

  it("limits Sky to the selected satellite and releases it on deselection", async () => {
    p.supply.mock.calls[0]![2]([station]);
    p.panel.value = null;
    p.mode.value = "Sky";
    await nextTick();
    expect(p.worker.last).toMatchObject({ type: "predict", ids: [id], days: 1, trains: false });
    p.worker.reply({ type: "passes", request: p.worker.last.request, passes });
    expect(p.target.value?.id).toBe(id);
    p.selected.value = 0;
    await nextTick();
    expect(p.worker.last.type).toBe("cancel");
    expect(p.target.value).toBeNull();
  });

  it("requests only the selected object in Finder and defers refresh while a search is running", async () => {
    p.supply.mock.calls[0]![2]([station]);
    p.finder.value = true;
    await nextTick();
    const query = p.worker.last;
    expect(query).toMatchObject({ ids: [id], days: 1, rows: [], trains: false, finder: true });
    p.now.value += 60000;
    await nextTick();
    expect(p.worker.last).toBe(query);
    p.worker.reply({ type: "passes", request: query.request, passes });
    expect(p.target.value?.visible).toBe(true);
    p.now.value += 60000;
    await nextTick();
    expect(p.worker.last.request).toBeGreaterThan(query.request);
  });

  it("retries once, dismisses stale progress on failure and recovers on manual retry", () => {
    p.supply.mock.calls[0]![2]([station]);
    p.worker.reply({ type: "passes", request: p.worker.last.request, pending: true, checking: true, passes });
    p.worker.onerror!();
    expect(p.worker.terminate).toHaveBeenCalledOnce();
    const retry = WorkerStub.instances[1]!;
    expect(p.supply.mock.calls[1]![0]).toContain(id);
    p.supply.mock.calls[1]![2]([station]);
    const failedRequest = retry.last.request;
    retry.onmessageerror!();
    retry.reply({ type: "passes", request: failedRequest, passes });
    expect(WorkerStub.instances).toHaveLength(2);
    expect(p.predictionError.value).toBe(true);
    expect(p.calculating.value).toBe(false);
    expect(p.checking.value).toBe(false);
    expect(p.passes.value).toEqual([]);
    p.predict();
    p.supply.mock.calls[2]![2]([station]);
    const fresh = WorkerStub.instances[2]!;
    fresh.reply({ type: "passes", request: fresh.last.request, passes });
    expect(p.predictionError.value).toBe(false);
    expect(p.passes.value).toEqual(passes);
  });
});

describe("planner presentation", () => {
  it("only considers the most recent three qualifying Starlink launches", () => {
    const groups = ["2026-003", "2026-005", "2026-002", "2026-001", "2026-004", "malformed"];
    const entries = groups.flatMap((code) =>
      ["A", "B", "C"].map((suffix) => ({
        ...station,
        info: {
          ...station.info,
          code: code + suffix,
          name: code === "2026-005" && suffix === "C" ? "OTHER" : "STARLINK-1",
        },
      })),
    );
    const index = new Map(entries.map((entry, i) => [i, entry]));
    expect(recentLaunches(index).map((group) => group[0]!.info.code)).toEqual(["2026-004A", "2026-003A", "2026-002A"]);
  });

  it("rounds up the final second and carries over minutes and hours", () => {
    expect([3600000, 59999, 1, 0, -1000].map(countdown)).toEqual([
      "1h 0m 00s",
      "1m 00s",
      "0m 01s",
      "In progress",
      "In progress",
    ]);
  });
});

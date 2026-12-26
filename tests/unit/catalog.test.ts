import limits from "../fixtures/catalog-limits.json";
import { catalogStamp, downloadCatalog, readSnapshot, saveSnapshot } from "../../app/lib/catalogPolicy";
import { createPinia, setActivePinia } from "pinia";
import { nextTick } from "vue";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parseCatalog } from "../../app/lib/orbit";
import { useTracker } from "../../app/stores/tracker";
import { WorkerStub } from "../fixtures/worker";
import { findPasses } from "../fixtures/passes";
import { readFileSync } from "node:fs";

const example = readFileSync(new URL("../fixtures/denver.csv", import.meta.url), "utf8");
const [header, row] = example.trim().split("\n") as [string, string];
const parseExample = parseCatalog(example)[0]!;
const epoch = Date.parse("2026-12-19T06:00Z");

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("catalog integrity", () => {
  it.each(limits)(
    "shares the updater limits for $count records after $previous, shift $hours h",
    ({ count, previous, hours, accepted }) => {
      const rows = Array.from({ length: count }, () => ({ ...parseExample.info, epoch: epoch + hours * 3600000 }));
      const stamp = () => catalogStamp(rows, { count: previous, epoch });
      if (accepted) expect(stamp().count).toBe(count);
      else expect(stamp).toThrow();
    },
  );

  it.each([
    row.replace("48274", "0"),
    row.replace("48274", "-5"),
    row.replace("15.59329943", "0"),
    row.replace("2026-12-19", "invalid"),
    row.replace("2026-12-19", "2026-02-30"),
    row.replace(".0005354", "1"),
    row.replace(".11909E-3", "1e999"),
    row.replace("48274", "100000").replace("41.4699", ""),
    row.replace("TIANHE", "DUPLICATE"),
  ])("rejects a bad update even if it contains good records (%#)", (bad) => {
    expect(() => parseCatalog([header, row, bad].join("\n"))).toThrow();
  });

  it("requires the orbit columns", () => {
    expect(() => parseCatalog(example.replace("MEAN_MOTION_DDOT", "UNKNOWN"))).toThrow();
  });

  it("stores and reads only the public CSV with its epoch and count", async () => {
    vi.stubGlobal("location", { protocol: "https:" });
    const cache = new Map<string, Response>();
    const put = vi.fn((key: string, response: Response) => cache.set(key, response));
    vi.stubGlobal("caches", { open: async () => ({ put, match: (key: string) => cache.get(key)?.clone() }) });
    await saveSnapshot(example, { epoch, count: 1000 });
    expect([...cache.keys()]).toEqual(["/data/active.csv"]);
    expect(await readSnapshot()).toEqual({ text: example, epoch, count: 1000 });

    cache.set(
      "/data/active.csv",
      new Response(example, { headers: { "X-Orbit-Epoch": String(epoch), "X-Orbit-Count": "99" } }),
    );

    expect(await readSnapshot()).toBeUndefined();
  });

  it("uses the embedded CSV on file URLs without accessing the network or caches", async () => {
    const fetch = vi.fn(),
      open = vi.fn();
    vi.stubGlobal("location", { protocol: "file:" });
    vi.stubGlobal("fetch", fetch);
    vi.stubGlobal("snapshotCSV", example);
    vi.stubGlobal("caches", { open });
    const text = await downloadCatalog(new AbortController().signal);
    expect(text).toBe(example);
    await saveSnapshot(text, { epoch, count: 1000 });
    expect(await readSnapshot()).toBeUndefined();
    expect(open).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe("catalog updates", () => {
  const objects = Array.from({ length: 1000 }, (_, i) => ({
    id: 25544 + i,
    name: "Test " + i,
    epoch,
    period: 90,
    inclination: 45,
    code: "",
  }));
  const csv = [header, ...Array.from({ length: 32 }, (_, i) => row.replace("48274", String(25544 + i)))].join("\n");
  const frame = { id: 25544, time: epoch, count: 1000, points: new Float32Array(3000), detail: null };
  const ready = { type: "ready", objects };
  const fetch = vi.fn<typeof globalThis.fetch>();
  let s: ReturnType<typeof useTracker>;

  beforeEach(() => {
    vi.useFakeTimers({ now: epoch });
    setActivePinia(createPinia());
    WorkerStub.install();
    vi.stubGlobal("document", { hidden: false, removeEventListener: vi.fn() });
    vi.stubGlobal("location", { protocol: "http:" });

    vi.stubGlobal(
      "fetch",
      fetch.mockReset().mockImplementation(async () => new Response(csv)),
    );

    s = useTracker();
  });

  afterEach(() => {
    s.stop();
    s.$dispose();
  });

  async function load() {
    const request = s.load();
    await vi.advanceTimersByTimeAsync(0);
    const worker = WorkerStub.instances.at(-1)!;
    worker.reply(ready);
    await request;
    return worker;
  }

  it("ignores a superseded catalog and falls back to ISS for a missing shared ID", async () => {
    s.select(999999);
    const pending = s.load();
    await vi.advanceTimersByTimeAsync(0);
    const first = WorkerStub.instances[0]!;
    const current = await load();
    await pending;
    expect(first.terminate).toHaveBeenCalledOnce();
    first.reply({ ...ready, objects: objects.slice(0, 1) });
    expect(s.catalogue).toHaveLength(1000);
    expect(s.selected).toBe(25544);
    expect(current.last).toMatchObject({ id: 25544, interpolate: true, path: true });
  });

  it("requests one frame when history restores a view, satellite and preview time together", async () => {
    const worker = await load();
    worker.reply({ type: "frame", generation: worker.last.generation, result: frame });
    worker.postMessage.mockClear();

    const restored = { ...frame, id: 25545, time: epoch + 60000 };
    s.select(restored.id, false);
    s.changeMode("Map");
    s.jump(restored.time);
    await nextTick();

    expect(worker.last).toMatchObject({ type: "frame", id: restored.id, time: restored.time });
    worker.reply({ type: "frame", generation: worker.last.generation, result: restored });

    expect(worker.postMessage).toHaveBeenCalledOnce();
    expect(s.data).toBe(restored);
  });

  it("discards a late frame after a mode change and requests only the selected slot for Sky", async () => {
    const worker = await load();
    const old = worker.last;
    s.observe({ lat: 39.75, lon: -105 });
    s.changeMode("Sky");
    await nextTick();
    worker.reply({ type: "frame", result: frame, generation: old.generation });
    expect(s.data).toBeNull();
    expect(worker.last).toMatchObject({ compact: true, indices: [0], sky: true, interpolate: false });
    worker.reply({ type: "frame", generation: worker.last.generation, result: { ...frame, count: 1, slots: [0] } });
    expect(s.data?.slots).toEqual([0]);

    s.showPath = false;
    await nextTick();
    expect(worker.last).toMatchObject({ type: "frame", sky: false, path: false });
    worker.reply({ type: "frame", generation: worker.last.generation, result: frame });

    s.showPath = true;
    await nextTick();
    expect(worker.last).toMatchObject({ type: "frame", sky: true, path: false });
  });

  it("keeps the chosen Finder path across a time jump but drops the outdated satellite position", async () => {
    const worker = await load();
    const place = { lat: 39.75, lon: -105 };
    const upcoming = findPasses(parseExample, place, epoch).find((p) => p.visible)!;
    const pass = { ...upcoming, id: frame.id };
    const sky = [pass.start, pass.peak, pass.end];
    const first = worker.last;

    s.observe(place);
    s.openFinder(pass);
    await nextTick();
    worker.reply({ type: "frame", result: frame, generation: first.generation, sky });
    expect(s.skyArc).toEqual([]);
    expect(worker.last.sky).toEqual({ start: pass.start.time, end: pass.end.time });

    const { generation } = worker.last;
    s.time = pass.peak.time;
    worker.reply({ type: "frame", generation, result: frame, sky });
    expect(s.skyArc).toEqual(sky);
    expect(s.data).toBeNull();
    expect(worker.last).toMatchObject({ generation, time: pass.peak.time });

    worker.reply({ type: "frame", generation, result: { ...frame, time: pass.peak.time } });
    expect(s.data?.time).toBe(pass.peak.time);
    expect(s.skyArc).toEqual(sky);
  });

  it("invalidates in-flight paths when hidden and resamples the paused pass when enabled again", async () => {
    const worker = await load();
    const place = { lat: 39.75, lon: -105 };
    const pass = { ...findPasses(parseExample, place, epoch)[0]!, id: frame.id };
    const sky = [pass.start, pass.peak, pass.end];
    const first = worker.last;
    s.observe(place);
    s.previewPass(pass);
    s.openFinder();
    await nextTick();
    worker.reply({ type: "frame", result: frame, generation: first.generation });
    const preview = worker.last;
    expect(preview.sky).toEqual({ start: pass.start.time, end: pass.end.time });

    s.showPath = false;
    await nextTick();
    const result = { ...frame, time: pass.peak.time };
    worker.reply({ type: "frame", generation: preview.generation, result, sky });
    expect(worker.last.sky).toBe(false);
    expect(s.skyArc).toEqual([]);
    worker.reply({ type: "frame", generation: worker.last.generation, result });

    s.showPath = true;
    await nextTick();
    expect(worker.last.sky).toEqual(preview.sky);
    expect(worker.last.generation).toBeGreaterThan(preview.generation);
    worker.reply({ type: "frame", generation: worker.last.generation, result, sky });
    expect(s.skyArc).toEqual(sky);

    s.finder = false;
    await nextTick();
    expect(worker.last.sky).toBe(true);
    expect(s.skyArc).toEqual([]);
  });

  it("keeps a healthy worker when an update is truncated", async () => {
    const active = await load();
    expect(s.checkedAt).toBe(epoch);
    vi.setSystemTime(epoch + 3600000);
    active.reply({ type: "frame", result: frame, generation: active.last.generation });
    fetch.mockResolvedValueOnce(new Response(csv + "\n"));
    const pending = s.load();
    await vi.advanceTimersByTimeAsync(0);
    const candidate = WorkerStub.instances[1]!;
    candidate.reply({ type: "ready", objects: objects.slice(0, 300) });
    await pending;
    expect(candidate.terminate).toHaveBeenCalledOnce();
    expect(active.terminate).not.toHaveBeenCalled();
    expect(s.cached).toBe(true);
    expect(s.checkedAt).toBe(epoch);
    expect(s.data?.count).toBe(1000);
    expect(s.isReady).toBe(true);
    expect(s.error).toBe("");
  });

  it("retries server errors with backoff and cancels outstanding retries on shutdown", async () => {
    fetch.mockImplementation(async () => new Response("unavailable", { status: 503 }));
    await s.load();
    expect(s.error).toContain("Could not load");
    await vi.advanceTimersByTimeAsync(29999);
    expect(fetch).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(60000);
    expect(fetch).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(fetch).toHaveBeenCalledTimes(3);
    s.stop();
    await vi.advanceTimersByTimeAsync(900000);
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it("terminates an unresponsive parser and can recover on manual retry", async () => {
    const pending = s.load();
    await vi.advanceTimersByTimeAsync(20001);
    await pending;
    expect(WorkerStub.instances[0]!.terminate).toHaveBeenCalledOnce();
    expect(s.isReady).toBe(false);
    expect(s.error).toContain("Could not load");
    await load();
    expect(s.cached).toBe(false);
    expect(s.error).toBe("");
    expect(s.isReady).toBe(true);
  });
});

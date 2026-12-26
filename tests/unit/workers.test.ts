import type {
  FrameRequest,
  FrameReply,
  PredictionRequest,
  PredictionReply,
  PropagationReply,
  PropagationRequest,
} from "../../app/types/workers";
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { parseCatalog } from "../../app/lib/orbit";

const csv = readFileSync(new URL("../fixtures/denver.csv", import.meta.url), "utf8");
const station = parseCatalog(csv)[0]!;
const id = station.info.id;
const place = { lat: 39.75, lon: -105 };
const time = Date.parse("2026-12-20T01:06:16Z");

// Run the actual worker entry points with a fresh message channel for each test.
async function channel<T extends PredictionReply | PropagationReply>(
  name: T extends PropagationReply ? "propagation" : "predict",
) {
  const messages: T[] = [];
  const worker = {
    onmessage: undefined as undefined | ((message: { data: unknown }) => void | Promise<void>),
    postMessage(message: T, options?: StructuredSerializeOptions) {
      messages.push(structuredClone(message, options));
    },
  };
  vi.stubGlobal("self", worker);
  if (name === "propagation") await import("../../app/workers/propagation");
  else await import("../../app/workers/predict");
  return {
    send: (data: T extends PropagationReply ? PropagationRequest : PredictionRequest) => worker.onmessage!({ data }),
    messages,
    last: () => messages.at(-1)!,
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

const frameRequest: FrameRequest = {
  type: "frame",
  id,
  time,
  place,
  generation: 1,
  sky: false,
  compact: false,
  smooth: false,
  path: false,
  radar: false,
  interpolate: false,
  minimum: 10,
};

describe("position worker", () => {
  it("reports malformed input and serves the requested target records after a valid load", async () => {
    const { send, last } = await channel<Extract<PropagationReply, { type: "targets" }>>("propagation");
    await send({ type: "load", csv: "broken" });
    expect(last()).toMatchObject({ type: "error" });
    await send({ type: "load", csv });
    expect(last()).toEqual({ type: "ready", objects: [station.info] });
    await send({ type: "targets", token: 7, ids: [id, 999999], trains: true });
    expect(last()).toMatchObject({ type: "targets", token: 7 });
    expect(last().rows.map((r) => r.info)).toEqual([station.info]);
  });

  it("transfers live position buffers without detaching the next frame or resending an unchanged orbit", async () => {
    const { send, last } = await channel<FrameReply>("propagation");
    const request = { ...frameRequest, interpolate: true, path: true };
    await send({ type: "load", csv });
    await send(request);
    const first = last();
    expect(first.arc).toHaveLength(241);
    expect(first.result.velocity).toHaveLength(3);
    await send({ ...request, time: time + 100 });
    expect(last().arc).toBeUndefined();
    expect(last().result.points).toHaveLength(3);
    expect(last().result.points).not.toEqual(first.result.points);
    await send({ ...request, generation: 2 });
    expect(last().generation).toBe(2);
    expect(last().arc).toHaveLength(241);
  });

  it("keeps compact sky slots aligned and applies the minimum elevation to Radar", async () => {
    const { send, last } = await channel<FrameReply>("propagation");
    await send({ type: "load", csv });
    await send({ ...frameRequest, sky: true, compact: true, indices: [0] });
    expect(last().result.slots).toEqual([0]);
    expect(last().sky).toHaveLength(361);
    expect(last().sky![180]).toEqual(last().result.detail);
    await send({ ...frameRequest, radar: true, minimum: 10, generation: 2 });
    expect(last().result.contacts).toMatchObject([{ index: 0, visible: true }]);
    await send({ ...frameRequest, radar: true, minimum: 65, generation: 3 });
    expect(last().result.contacts).toMatchObject([{ index: 0, visible: false }]);
  });

  it("samples the chosen Finder window hours ahead without changing the live frame or resending the track", async () => {
    const { send, last } = await channel<FrameReply>("propagation");
    await send({ type: "load", csv });
    const sky = { start: time - 16119, end: time + 17429 };
    const request = { ...frameRequest, compact: true, indices: [0], time: time - 17 * 3600000, sky };
    await send(request);
    expect(last().result.detail?.time).toBe(request.time);
    const path = last().sky!;
    expect(path[0]?.time).toBe(sky.start);
    expect(path.at(-1)?.time).toBe(sky.end);
    expect(path.length).toBeGreaterThan(3);

    await send({ ...request, time });
    expect(last().result.detail?.time).toBe(time);
    expect(last().sky).toBeUndefined();

    await send({ ...request, sky: { start: time, end: time + 86400000 } });
    expect(last().sky).toHaveLength(361);
  });
});

type ForecastReply = Extract<PredictionReply, { type: "passes" }>;

const forecast: PredictionRequest = {
  type: "predict",
  request: 1,
  rows: [station],
  ids: [id],
  place,
  time: Date.parse("2026-12-19T20:05Z"),
  days: 1,
  minimum: 10,
  trains: false,
};

describe("pass worker", () => {
  it("keeps the traveled part of a Finder pass across a forecast cache boundary", async () => {
    const { send, last } = await channel<ForecastReply>("predict");
    await send(forecast);
    const bucket = 600000;
    const crossing = last().passes.find((p) => Math.floor(p.start.time / bucket) < Math.floor(p.end.time / bucket))!;
    const boundary = Math.floor(crossing.end.time / bucket) * bucket;
    const request = { ...forecast, time: boundary, rows: [] };

    await send({ ...request, request: 2 });
    expect(last().passes[0]!.start.time).toBe(boundary);
    await send({ ...request, request: 3, finder: true });
    expect(last().passes[0]!.start.time).toBe(crossing.start.time);
  });

  it("reports the preliminary passes before the completed train scan and omits unknown targets", async () => {
    const { send, last, messages } = await channel<ForecastReply>("predict");
    await send({ ...forecast, trains: true, ids: [123456, id] });
    const partial = messages.find((m) => m.checking);
    expect(partial?.pending).toBe(true);
    expect(last().clusters).toEqual([]);
    const passes = last().passes;
    expect(passes).toEqual(partial?.passes);
    expect(new Set(passes.map((p) => p.id))).toEqual(new Set([id]));
    expect(passes.find((p) => p.visible)).toMatchObject({ endReason: "shadow" });
  });

  it("reports a train separately when three objects in a single launch share a visible track", async () => {
    const { send, last } = await channel<ForecastReply>("predict");
    const rows = ["A", "B", "C"].map((suffix, i) => ({
      sat: station.sat,
      info: { ...station.info, id: 100 + i, code: "2026-123" + suffix, name: "STARLINK-" + i },
    }));
    await send({ ...forecast, rows, ids: [], trains: true });
    expect(last().passes).toEqual([]);
    expect(last().clusters).toContainEqual(expect.objectContaining({ train: [100, 101, 102], visible: true }));
  });

  it("reuses supplied rows but invalidates forecasts after elevation, observer and range changes", async () => {
    const { send, last } = await channel<ForecastReply>("predict");
    await send(forecast);
    const initial = last().passes;
    expect(initial.some((p) => p.peak.el < 30)).toBe(true);
    await send({ ...forecast, rows: [], request: 2, minimum: 30 });
    expect(last().passes.length).toBeGreaterThan(0);
    expect(last().passes.every((p) => p.peak.el >= 30)).toBe(true);
    await send({ ...forecast, rows: [], request: 3, place: { lat: 90, lon: 0 } });
    expect(last().passes).toEqual([]);
    await send({ ...forecast, rows: [], request: 4, days: 7 });
    expect(last().passes.length).toBeGreaterThan(initial.length);
    expect(last().passes.at(-1)!.start.time).toBeGreaterThan(forecast.time + 6 * 86400000);
  });

  it("drops completed sightings while reusing the same ten-minute interval", async () => {
    const { send, last } = await channel<ForecastReply>("predict");
    await send({ ...forecast, time });
    const active = last().passes[0]!;
    expect(active.start.time).toBeLessThan(time);
    expect(active.end.time).toBeGreaterThan(time);
    expect(Math.floor(active.end.time / 600000)).toBe(Math.floor(time / 600000));
    await send({ ...forecast, time: active.end.time, rows: [], request: 2 });
    expect(last().passes[0]!.start.time).toBeGreaterThan(active.end.time);
  });

  it("suppresses remaining messages from a cancelled search, then accepts a new observer", async () => {
    const { send, messages, last } = await channel<ForecastReply>("predict");
    const pending = send({ ...forecast, days: 7 });
    await send({ request: 2, type: "cancel", forget: true });
    await pending;
    expect(messages).toHaveLength(0);
    await send({ ...forecast, request: 3 });
    expect(last().request).toBe(3);
    expect(last().passes.length).toBeGreaterThan(0);
  });
});

import { readFileSync } from "node:fs";
import { describe, it, expect, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { Vector3 } from "three";
import { compass, frame, illumination, normal, parseCatalog, rad, sample } from "../../app/lib/orbit";
import { assess, viewingTarget } from "../../app/lib/planner";
import { finderGuide } from "../../app/lib/finderGuide";
import { hour, opticallyPossible } from "../../app/lib/passes";
import { overhead } from "../../app/lib/radar";
import { horizonLine } from "../../app/rendering/mapLayers";
import { trailTint } from "../../app/rendering/orbitSamples";
import { positionStream } from "../../app/lib/positions";
import { orbitalAxes } from "../../app/rendering/orbitLayers";
import { useTracker } from "../../app/stores/tracker";
import { findPasses, nextRise } from "../fixtures/passes";

const records = parseCatalog(readFileSync(new URL("../fixtures/denver.csv", import.meta.url), "utf8"));
const station = records[0]!;

const id = station.info.id,
  place = { lat: 39.75, lon: -105 };

const now = Date.parse("2026-12-19T20:05:00Z");
const passes = findPasses(station, place, now);
const first = passes.find((p) => p.visible)!;
const peak = first.peak;

describe("Viewing windows", () => {
  it("guides the Denver viewer to the evening pass instead of the afternoon rise", () => {
    const rise = nextRise(station, place, now)!;
    expect(compass(rise.az)).toBe("SW");
    expect(new Date(rise.time).toISOString().slice(11, 16)).toBe("21:48");
    const plan = viewingTarget(passes, null, id, now)!;
    expect(new Date(plan.start.time).toISOString().slice(0, 16)).toBe("2026-12-20T01:03");
    expect(compass(plan.start.az)).toBe("W");
    expect(plan.start.el).toBeCloseTo(10, 0);
    expect(plan.endReason).toBe("shadow");
    expect(sample(station.sat, plan.end.time + 1000, place)?.lit).toBe(false);
    expect(Number.isFinite(assess(plan, place).magnitude)).toBe(true);
  });

  it("retains an explicitly chosen week pass even when another pass is sooner", () => {
    const week = findPasses(station, place, now, 7 * 24 * hour, 20);
    const late = week.filter((p) => p.visible).at(-1)!;
    expect(late.start.time).toBeGreaterThan(now + 5 * 24 * hour);
    expect(week.every((p) => p.peak.el >= 20)).toBe(true);
    expect(viewingTarget(passes, late, id, now)).toEqual(late);
    expect(viewingTarget(passes, late, id, late.end.time)).toBeNull();
    expect(viewingTarget(passes, late, 100, now)).toBeNull();
  });

  it("keeps the pass through the live transition, then invalidates it on a location change", () => {
    setActivePinia(createPinia());
    const s = useTracker();
    s.observe(place);
    s.select(id);
    s.realtime();
    s.openFinder(first);
    expect(s.chosen).toEqual(first);
    s.minimum = 25;
    expect(s.chosen).toBeNull();
    s.openFinder(first);
    s.observe({ lat: 1, lon: 2 });
    expect(s.chosen).toBeNull();
  });

  it("stops an accelerated day at precisely 24 hours", () => {
    vi.useFakeTimers();
    vi.stubGlobal("document", { hidden: false, addEventListener: vi.fn(), removeEventListener: vi.fn() });
    vi.stubGlobal("fetch", () => new Promise(() => {}));
    setActivePinia(createPinia());
    const s = useTracker();

    try {
      s.start();
      s.jump(now);
      s.dayLapse();
      vi.advanceTimersByTime(60400);
      expect(s.time).toBe(now + 24 * hour);
      expect(s.rate).toBe(0);
    } finally {
      s.stop();
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  });
});

describe("Finder guidance", () => {
  const start = first.start.time;
  const end = first.end.time;

  it.each([
    [17 * hour, "Upcoming", "Starts in 17h 0m 00s"],
    [5 * 60_000, "Approaching", "Starts in 5m 00s"],
    [1, "Approaching", "Starts in 0m 01s"],
  ] as const)("points at the predicted start with %i ms to go", (lead, phase, timer) => {
    const guide = finderGuide(start - lead, true, first, null, null);
    expect(guide).toEqual({ phase, target: first.start, isStart: true, timer });
  });

  it("prefers the chosen start over a current position until the pass begins", () => {
    const before = sample(station.sat, start - 1000, place)!;
    expect(before.el).toBeGreaterThan(0);
    expect(finderGuide(before.time, true, first, null, before).target).toBe(first.start);

    const atStart = finderGuide(start, true, first, null, null);
    expect(atStart.phase).toBe("Visible now");
    expect(atStart.target).toBeNull();
    expect(atStart.timer).toMatch(/ left$/);

    const tracking = finderGuide(peak.time, true, first, null, peak);
    expect(tracking.target).toBe(peak);
    expect(tracking.isStart).toBe(false);
    expect(finderGuide(end - 1, true, first, null, null).timer).toBe("0m 01s left");
  });

  it("clears both the marker and timer during the completion notice even with another pass queued", () => {
    const previousEnd = start - hour;
    const guide = finderGuide(previousEnd, true, first, previousEnd, peak);
    expect(guide).toEqual({ phase: "Pass complete", target: null, isStart: false, timer: "" });
    expect(finderGuide(previousEnd + 20_000, true, first, previousEnd, null).target).toBe(first.start);
  });

  it("never substitutes a future start or countdown for the preview position", () => {
    const preview = finderGuide(start - hour, false, first, null, peak);
    expect(preview).toEqual({ phase: "Preview", target: peak, isStart: false, timer: "" });
    expect(finderGuide(start - hour, false, first, null, { ...peak, el: -1 }).target).toBeNull();
  });
});

describe("Shared orbit geometry", () => {
  it("shows the same bearing and elevation in radar and the planner", () => {
    const f = frame(records, peak.time, id, place);
    const contacts = overhead(f.points, [0], place, peak.time, 10);
    expect(contacts).toHaveLength(1);
    expect(contacts[0]!.az).toBeCloseTo(peak.az, 3);
    expect(contacts[0]!.el).toBeCloseTo(peak.el, 3);
    expect(contacts[0]!.visible).toEqual(opticallyPossible(peak, place));
    expect(overhead(f.points, [0], place, peak.time, 75)[0]!.visible).toBe(false);
    expect(overhead(f.points, [0], { lat: -place.lat, lon: 75 }, peak.time, 10)).toHaveLength(0);
  });

  it("resolves penumbra and full shadow and colors the trail", () => {
    expect(illumination([-2, 1, 0], [1, 0, 0])).toBe("Penumbra");
    expect(illumination([-2, 0.95, 0], [1, 0, 0])).toBe("Umbra");
    expect(illumination([-2, 1.05, 0], [1, 0, 0])).toBe("Sunlit");
    expect(trailTint(peak, "Sunlight")).not.toBe(trailTint({ ...peak, lit: false }, "Sunlight"));
  });

  it("places the ascending node at a northbound equatorial crossing", () => {
    const { normal: axis, node, inclination } = orbitalAxes(peak);
    expect(node.y).toBeCloseTo(0);
    expect(axis.dot(node)).toBeCloseTo(0);
    expect(axis.clone().cross(node).y).toBeGreaterThan(0);
    expect(inclination).toBeCloseTo(station.info.inclination, 0);
  });

  it("closes the map footprint at its horizon even across the date line", () => {
    const center = { ...peak, lat: 73, lon: 179 };
    const path = horizonLine(center);
    const v = new Vector3(...normal(center));

    for (const p of path) {
      expect(Math.abs(p.lon)).toBeLessThanOrEqual(180);
      expect(v.dot(new Vector3(...normal(p)))).toBeCloseTo(6371 / (6371 + center.height), 6);
    }

    expect(Math.abs(path.at(-1)!.lat - path[0]!.lat) * rad).toBeLessThan(1e-6);
  });

  it("respects sparse selections and keeps the original catalog slots", () => {
    const f = frame([station, station], now, id, place, [1], true);
    expect(f.count).toBe(1);
    expect(f.points.slice(0, 3)).toEqual(new Float32Array(3));
    expect(f.detail?.p[0]).toBeCloseTo(f.points[3]!, 5);
    expect(f.velocity).toHaveLength(6);
  });

  it("interpolates live dots with bounded error and abandons old selections", () => {
    const positions = positionStream();

    for (const t of [now + 1234, now + 4500, now - 1223]) {
      const f = positions(records, t, id, place, undefined, 0, station);
      const exact = sample(station.sat, t, place)!;
      expect(new Vector3().fromArray(f.points).distanceTo(new Vector3(...exact.p)) * 6371).toBeLessThan(0.03);
      expect(f.detail?.p).toEqual(exact.p);
    }

    expect(positions(records, now, 0, null, [], 1, undefined).count).toBe(0);
  });
});

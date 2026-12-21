import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { createPinia, setActivePinia } from "pinia";
import { twoline2satrec } from "satellite.js";
import { useTracker } from "../../app/stores/tracker";
import { sunFraction, compactFrame, parseCatalog, sample, type ObjectInfo } from "../../app/lib/orbit";
import { passSearch, hour } from "../../app/lib/passes";
import { overhead } from "../../app/lib/radar";
import { catalogStamp, staleOrbit, distantPreview } from "../../app/lib/catalogPolicy";
import { placeCluster } from "../../app/rendering/mapLayers";
import { frameBudget } from "../../app/rendering/frameBudget";
import { deviceAxes, smoothAxes } from "../../app/lib/pointing";
import { findPasses } from "../fixtures/passes";

const row = parseCatalog(readFileSync(new URL("../fixtures/denver.csv", import.meta.url), "utf8"))[0]!;
const denver = { lat: 39.75, lon: -105 };
const now = Date.parse("2026-12-19T20:05:00Z");

describe("Independent orbital checks", () => {
  // Skyfield 1.55 with the same OMM, wgs84.latlon(39.75,-105) and find_events
  // from 01:00 through 01:20 UTC on Dec 20, 2026 at 10° geometric elevation.
  it.each([
    [0, 7.658, 60.401],
    [1609, 8.285, 60.2978],
  ] as const)("matches the Denver rise and peak at %i metres", (elevation, seconds, peak) => {
    const place = { ...denver, elevation };
    const pass = findPasses(row, place, now).find((p) => p.visible)!;
    const rise = Date.parse("2026-12-20T01:03:00Z") + 1000 * seconds;
    expect(Math.abs(pass.start.time - rise)).toBeLessThan(1000);
    expect(Math.abs(pass.peak.time - Date.parse("2026-12-20T01:06:16.570Z"))).toBeLessThan(1000);
    expect(Math.abs(pass.peak.el - peak)).toBeLessThan(0.01);
    const f = compactFrame([row], pass.peak.time, row.info.id, place, [0]);
    expect(overhead(f.points, [0], place, f.time, 10)[0]?.el).toBeCloseTo(pass.peak.el, 3);
    expect(pass.endReason).toBe("shadow");
    expect(sample(row.sat, pass.end.time + 100, place)?.lit).toBe(false);
  });

  // JPL Horizons vectors in Skyfield 1.55 tests/test_earth_satellites.py,
  // test_iss_against_horizons, projected with wgs84.geographic_position_of.
  // NoradTrack uses UTC for Earth rotation instead of UT1.
  it.each([
    ["2018-07-03T23:58:50.816Z", 51.74388, 99.69563, 413.406],
    ["2018-07-04T23:58:50.816Z", -49.1013, -58.04483, 419.543],
  ] as const)("tracks the historical ISS reference at %s", (time, lat, lon, height) => {
    const sat = twoline2satrec(
      "1 25544U 98067A   18184.80969102  .00001614  00000-0  31745-4 0  9993",
      "2 25544  51.6414 295.8524 0003435 262.6267 204.2868 15.54005638121106",
    );
    const observed = sample(sat, Date.parse(time), null)!;
    expect(Math.abs(observed.lat - lat)).toBeLessThan(0.001);
    expect(Math.abs(observed.lon - lon)).toBeLessThan(0.003);
    expect(Math.abs(observed.height - height)).toBeLessThan(0.05);
  });

  it("uses progressive illumination for a satellite crossing the penumbra", () => {
    const fractions = [0.95, 1, 1.05].map((y) => sunFraction([-2, y, 0], [1, 0, 0]));
    expect(fractions[0]).toBe(0);
    expect(fractions[1]).toBeCloseTo(0.5, 6);
    expect(fractions[2]).toBe(1);
  });

  it("detects a grazing pass between coarse samples", () => {
    const a = findPasses(row, denver, now).find((p) => p.visible)!;
    const fine = findPasses(row, denver, a.peak.time - 7500, 15000, a.peak.el - 0.01);
    expect(fine).toHaveLength(1);
    expect(fine[0]!.end.time - fine[0]!.start.time).toBeLessThan(15000);
  });

  it("can interrupt a week forecast inside a single satellite search", () => {
    const search = passSearch(row, denver, now, 7 * 24 * hour);
    expect(search.next().done).toBe(false);
    expect(search.return([]).done).toBe(true);
  });
});

describe("Continuity", () => {
  it("rejects truncated and older snapshots and distinguishes predictions from stale inputs", () => {
    const catalog = Array.from({ length: 2000 }, () => ({ epoch: now }) as ObjectInfo);
    const stamp = catalogStamp(catalog);
    expect(() => catalogStamp(catalog.slice(0, 1100), stamp)).toThrow();

    expect(() =>
      catalogStamp(
        catalog.map((o) => ({ ...o, epoch: now - 86400000 })),
        stamp,
      ),
    ).toThrow();

    expect(staleOrbit(now, now + hour)).toBe(false);
    expect(staleOrbit(now - 96 * hour, now)).toBe(true);
    expect(distantPreview(now, now + 120 * hour)).toBe(true);
  });

  it("resumes the originating view and only reopens the planner when requested", () => {
    setActivePinia(createPinia());
    const s = useTracker();

    for (const mode of ["Sky", "Radar"] as const) {
      s.place = null;
      s.changeMode(mode);
      s.pickLocation();
      s.observe(denver);
      expect([s.mode, s.panel]).toEqual([mode, null]);
      s.panel = "Passes";
      s.panel = "Location";
      s.pickLocation();
      s.observe(denver);
      expect([s.mode, s.panel]).toEqual([mode, "Passes"]);
    }
  });

  it("preserves viewing choices and refuses impossible elevations", () => {
    setActivePinia(createPinia());
    const s = useTracker();
    s.planner.day = "Tue";
    s.planner.tab = "7 days";
    s.observe({ ...denver, elevation: 12000 });
    s.changeMode("Map");
    expect(s.place).toBeNull();
    expect(s.planner.day).toBe("Tue");
    expect(s.planner.tab).toBe("7 days");
  });

  it("sends a compact slot mapping for the selected object", () => {
    const f = compactFrame([row, row, row], now, row.info.id, denver, [2]);
    expect(f.points.byteLength).toBe(12);
    expect(f.slots).toEqual([2]);
    expect(f.points[0]).toBeCloseTo(f.detail!.p[0]!, 5);
  });

  it("places cluster badges away from controls and each other", () => {
    const xy = placeCluster(
      40,
      40,
      14,
      390,
      504,
      [{ x: 78, y: 40, r: 21 }],
      [{ left: 0, top: 0, right: 64, bottom: 64 }],
    )!;
    expect(Math.max(xy.x, xy.y)).toBeGreaterThanOrEqual(82);
    expect(Math.hypot(xy.x - 78, xy.y - 40)).toBeGreaterThanOrEqual(35);
  });

  it("restores rendering quality after slow motion frames", () => {
    const factor = frameBudget();
    for (let i = 1; i <= 8; i++) factor(i * 48, true);
    expect(factor(432, true)).toBeLessThan(1);
    expect(factor(480, false)).toBe(1);
  });

  it("tracks deliberate turns more quickly than small tremors", () => {
    const start = deviceAxes(0, 90, 0, 0);

    function fraction(degrees: number) {
      const end = deviceAxes(degrees, 90, 0, 0);
      return start.forward.angleTo(smoothAxes(start, end, 16).forward) / start.forward.angleTo(end.forward);
    }

    expect(fraction(1)).toBeLessThan(fraction(5));
    expect(fraction(5)).toBeLessThan(fraction(15));
    expect(fraction(90)).toBeCloseTo(1);
  });

  it("smooths compass jitter through north without distorting the camera basis", () => {
    const a = deviceAxes(359, 90, 0, 0),
      b = deviceAxes(1, 90, 0, 0);
    const blend = smoothAxes(a, b, 30);
    expect(blend.forward.angleTo(a.forward)).toBeLessThan(a.forward.angleTo(b.forward));
    expect(blend.forward.angleTo(b.forward)).toBeGreaterThan(0);
    expect(blend.right.dot(blend.up)).toBeCloseTo(0, 6);
    expect(blend.up.dot(blend.forward)).toBeCloseTo(0, 6);
    expect(smoothAxes(a, b, 1000)).toBe(b);
  });
});

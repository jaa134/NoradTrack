import { describe, expect, it } from "vitest";
import { Vector3 } from "three";
import { orbitPose } from "../../app/rendering/camera";
import { R } from "../../app/lib/orbit";
import { readFileSync } from "node:fs";
import { compass, frame, normal, parseCatalog, sample, sunlit, trail, type XYZ } from "../../app/lib/orbit";
import { opticallyPossible, hour } from "../../app/lib/passes";
import { findPasses } from "../fixtures/passes";

const csv = readFileSync(new URL("../../public/data/active.csv", import.meta.url), "utf8");
const records = parseCatalog(csv);
const station = records.find((r) => r.info.id === 25544)!;
const place = { lat: 39.75, lon: -105 };
const time = station.info.epoch;

describe("Orbit model", () => {
  it("rejects empty and malformed catalogs", () => {
    expect(() => parseCatalog("<html>maintenance</html>")).toThrow();
    expect(() => parseCatalog("OBJECT_NAME,NORAD_CAT_ID\nTest,ABC")).toThrow();
  });

  it("keeps one stable coordinate slot per satellite", () => {
    const f = frame(records, time, station.info.id, place);
    expect(f.count).toBeGreaterThan(1000);
    expect(f.points.length).toBe(3 * records.length);
    expect(new Set(records.map((r) => r.info.id)).size).toBe(records.length);
    const i = records.indexOf(station);
    f.detail!.p.forEach((n, k) => expect(f.points[3 * i + k]).toBeCloseTo(n, 5));
    expect(f.detail!.height).toBeGreaterThan(250);
    expect(f.detail!.speed).toBeGreaterThan(7);
    expect(trail(station, time, place)[120]?.p).toEqual(f.detail!.p);
  });

  it("keeps the fast-forward and reverse camera close to propagated ISS positions", () => {
    const from = sample(station.sat, time, place)!;

    for (const dt of [-60, -36, 36, 60]) {
      const actual = sample(station.sat, time + dt * 1000, place)!;
      const camera = orbitPose(from, "Ahead", 0, 0, dt);
      expect(camera.eye.distanceTo(new Vector3(...actual.p)) * R).toBeLessThan(0.15);
    }
  });

  it("maps Greenwich and 90 degrees east to the correct axes", () => {
    expect(normal({ lat: 0, lon: 0 })[0]).toBeCloseTo(1);
    expect(normal({ lat: 0, lon: 90 })[2]).toBeCloseTo(-1);
  });

  it("distinguishes the sunlit side from Earth shadow", () => {
    const sun: XYZ = [1, 0, 0];
    expect(sunlit([-1.2, 0, 0], sun)).toBe(false);
    expect(sunlit([1.2, 0, 0], sun)).toBe(true);
    expect(sunlit([-0.1, 1.1, 0], sun)).toBe(true);
  });

  it("formats wraparound bearings without sorting them", () => {
    expect([359, 2, 90, 180, 270].map(compass)).toEqual(["N", "N", "E", "S", "W"]);
  });

  it("finds ordered windows, validates geometry and refines peak times", () => {
    const windows = findPasses(station, place, time, 48 * hour);
    expect(windows.length).toBeGreaterThan(0);

    for (const p of windows) {
      expect(p.start.time).toBeLessThan(p.end.time);
      expect(p.peak.el).toBeGreaterThanOrEqual(Math.max(p.start.el, p.end.el));
      expect(p.peak.el).toBeGreaterThanOrEqual(10);
      expect(sample(station.sat, p.start.time, place)!.az).toBeCloseTo(p.start.az, 5);
      expect(sample(station.sat, p.end.time, place)!.az).toBeCloseTo(p.end.az, 5);
      if (p.visible) expect(opticallyPossible(p.peak, place)).toBe(true);
    }
  });
});

it("keeps high orbit objects off the visual shortlist even when illuminated", () => {
  const pt = sample(station.sat, time, place)!;
  expect(opticallyPossible({ ...pt, height: 35786, el: 34, lit: true }, place)).toBe(false);
});

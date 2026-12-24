import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { Body, Equator, Horizon, Observer } from "astronomy-engine";
import { parseCatalog, R, sample, type Pass } from "../../app/lib/orbit";
import { hour } from "../../app/lib/passes";
import { assess, calendarFile, nightWindow, trains, solarHeight } from "../../app/lib/planner";
import { angles, direction, skyFor, stars } from "../../app/lib/sky";
import { deviceAxes, manualAxes, turnAxes, viewProjection } from "../../app/lib/pointing";
import { Vector3 } from "three";
import { layoutFinderTarget } from "../../app/rendering/finderTarget";
import { horizonRadius } from "../../app/rendering/space";
import { sunVisibility } from "../../app/rendering/solarDisc";
import { findPasses, nextRise } from "../fixtures/passes";

const place = { lat: 39.75, lon: -105 };
const when = Date.parse("2026-12-20T02:00:00Z");

const station = parseCatalog(readFileSync(new URL("../../public/data/active.csv", import.meta.url), "utf8")).find(
  (r) => r.info.id === 25544,
)!;

describe("Astronomical reference frame", () => {
  it("matches the topocentric lunar ephemeris", () => {
    const o = new Observer(place.lat, place.lon, 0);

    for (const t of [when, when + 12 * hour]) {
      const date = new Date(t),
        eq = Equator(Body.Moon, date, o, true, true);
      const expected = Horizon(date, o, eq.ra, eq.dec);
      const frame = skyFor(place, t);
      expect(frame.moon.az).toBeCloseTo(expected.azimuth, 1);
      expect(frame.moon.el).toBeCloseTo(expected.altitude, 1);
      expect(frame.lunar.pos.length() * R).toBeGreaterThan(350000);
      expect(frame.lunar.pos.length() * R).toBeLessThan(410000);
    }
  });

  it("places Polaris near the north pole for a northern observer", () => {
    const frame = skyFor(place, when),
      polaris = frame.stars.find((s) => s.star.name === "Polaris")!;
    expect(stars.length).toBeGreaterThan(5000);
    expect(Math.min(polaris.az, 360 - polaris.az)).toBeLessThan(1);
    expect(Math.abs(polaris.el - place.lat)).toBeLessThan(1);
  });

  it("uses the tangent to the spherical Earth for coverage", () => {
    const radius = 1 + 420 / R;
    expect(Math.cos(horizonRadius(radius)) * radius).toBeCloseTo(1);
  });
});

describe("Sun against the space background", () => {
  const earth = new Vector3(0, 0, -3.4);
  const horizon = Math.asin(1 / earth.length());
  const sunAt = (offset: number) => new Vector3(Math.sin(horizon + offset), 0, -Math.cos(horizon + offset));

  it("turns off the halo in shadow and restores it in open space", () => {
    expect(sunVisibility(sunAt(-0.01), earth, 1)).toBe(0);
    expect(sunVisibility(sunAt(0.01), earth, 1)).toBe(1);
    expect(sunVisibility(new Vector3(0, 0, 1), earth, 1)).toBe(1);
  });

  it("fades continuously across the limb", () => {
    const values = [-0.004, -0.002, 0, 0.002, 0.004].map((angle) => sunVisibility(sunAt(angle), earth, 1));
    expect(values[2]).toBeCloseTo(0.5, 2);
    for (let i = 1; i < values.length; i++) expect(values[i]).toBeGreaterThan(values[i - 1]!);
  });

  it("keeps some light when a smaller lunar disc crosses the center", () => {
    const sun = new Vector3(0, 0, -1);
    expect(sunVisibility(sun, new Vector3(0, 0, -55), 0.2727)).toBe(0);
    const visible = sunVisibility(sun, new Vector3(0, 0, -63), 0.2727);
    expect(visible).toBeGreaterThan(0);
    expect(visible).toBeLessThan(0.2);
  });
});

describe("Phone aiming", () => {
  it("handles upright north, portrait tilt, rotation and a bearing calibration", () => {
    const a = deviceAxes(0, 90, 0, 0);
    expect(a.forward.y).toBeCloseTo(1);
    expect(a.up.z).toBeCloseTo(1);
    const b = deviceAxes(270, 120, 0, 90);
    expect(angles(b.forward).az).toBeCloseTo(90);
    expect(angles(b.forward).el).toBeCloseTo(30);
    expect(b.right.dot(b.up)).toBeCloseTo(0);
    expect(angles(turnAxes(a, 30).forward).az).toBeCloseTo(30);
  });

  it("directs the user across north and hides targets behind the camera", () => {
    const { locate } = viewProjection(manualAxes(359, 20), 380, 770, 64);
    expect(locate(direction(359, 20)).x).toBeCloseTo(190);
    expect(locate(direction(1, 20)).x).toBeGreaterThan(190);
    expect(locate(direction(359, 22)).y).toBeLessThan(385);
    expect(locate(direction(179, -20)).z).toBeLessThan(0);
  });
});

describe("Finder target layout", () => {
  const viewport = { w: 390, h: 844 };
  const { locate } = viewProjection(manualAxes(0, 0), viewport.w, viewport.h, 68);

  it("reserves the marker and its label at the projected position", () => {
    const point = locate(direction(5, 10));
    const marker = layoutFinderTarget(viewport, point, 680);
    expect(marker.kind).toBe("marker");
    expect(marker.labelY).toBeLessThan(point.y);

    expect(marker.reserved).toEqual([
      [point.x, point.y],
      [point.x, marker.labelY],
    ]);
  });

  it("points left toward a target behind the observer and keeps its distance label inside", () => {
    const point = locate(direction(250, 0));
    const arrow = layoutFinderTarget(viewport, point, 680);
    expect(arrow).toMatchObject({ kind: "arrow", angle: point.arrow, distance: point.distance });
    expect(arrow.x).toBeLessThan(viewport.w / 2);
    expect(arrow.labelX).toBeGreaterThan(arrow.x);
  });

  it("switches from a marker to an arrow when the status panel covers the target", () => {
    const point = locate(direction(0, -20));
    expect(layoutFinderTarget(viewport, point, 700).kind).toBe("marker");

    const arrow = layoutFinderTarget(viewport, point, 620);
    expect(arrow.kind).toBe("arrow");
    expect(arrow.y).toBeLessThan(620);
    expect(arrow.labelY).toBeLessThan(arrow.y);
  });
});

describe("Tonight", () => {
  const passes = findPasses(station, place, when);

  it("bounds darkness at civil twilight and handles polar regions", () => {
    const n = nightWindow(place, when)!;
    expect(n.start).toBe(when);
    expect(solarHeight(place, n.end)).toBeCloseTo(-6, 1);
    expect(nightWindow({ lat: -89, lon: 0 }, when)).toBeNull();
    expect(nightWindow({ lat: 89, lon: 0 }, when)?.end).toBe(when + 24 * hour);
  });

  it("distinguishes horizon rise from the 10 degree viewing threshold", () => {
    const rise = nextRise(station, place, when)!;
    expect(sample(station.sat, rise.time, place)!.el).toBeLessThan(0.2);
    expect(sample(station.sat, rise.time - 1000, place)!.el).toBeLessThan(0);
  });

  it("groups only matching paths with at least three distinct IDs", () => {
    const p = passes[0]!;
    const path = (id: number, t: number): Pass => ({
      ...p,
      id,
      visible: true,
      peak: { ...p.peak, time: p.peak.time + t },
    });
    expect(trains([path(1, 0), path(2, 5000), path(2, 10000)])).toHaveLength(0);
    expect(trains([path(1, 0), path(2, 5000), path(3, 61000)])).toHaveLength(0);
    expect(trains([path(1, 0), path(3, 19000), path(2, 5000)])[0]?.train).toEqual([1, 2, 3]);
  });

  it("exports a UTC calendar reminder without observer coordinates", () => {
    const file = calendarFile(passes[0]!, "Space Station", when);
    expect(file).toContain("TRIGGER:-PT10M");
    expect(file).toMatch(/DTSTART:\d{8}T\d{6}Z/);
    expect(file).not.toContain("39.75");
    expect(assess(passes[0]!, place).score).toBeGreaterThan(0);
  });
});

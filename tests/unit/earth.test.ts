import { describe, it, expect, vi, afterEach } from "vitest";
import { Texture, TextureLoader, Vector3 } from "three";
import { existsSync } from "node:fs";
import { adaptExposure, ambientTarget, apparentSun } from "../../app/rendering/atmosphere";
import { auroraPhase, makeAurora, polarPose } from "../../app/rendering/aurora";
import { aquaURL, archiveDay, cloudObservation, combinePasses, observationDay } from "../../app/rendering/cloudData";
import { textureURL } from "../../app/rendering/texturePaths";

describe("Atmosphere and exposure", () => {
  it("bends the apparent Sun away from a grazing limb without changing the solar vector", () => {
    const eye = new Vector3(0, 0, 2);
    const sun = new Vector3(0.5, 0, -Math.sqrt(0.75));
    const original = sun.clone();
    const ray = apparentSun(eye, sun, new Vector3());
    expect(sun.equals(original)).toBe(true);
    expect(ray.length()).toBeCloseTo(1, 9);
    expect(ray.x).toBeGreaterThan(sun.x);
    const clear = new Vector3(1, 0, 0);
    expect(apparentSun(eye, clear, new Vector3()).equals(clear)).toBe(true);
  });

  it("dims the stars for visible sunlight and restores them more slowly", () => {
    expect(ambientTarget(1, 1, 0, true)).toBeLessThan(0.05);
    expect(ambientTarget(1, 0, 0, true)).toEqual(1);
    expect(ambientTarget(1, 1, 1, false)).toEqual(1);
    expect(ambientTarget(-1, 1, 1, true)).toBeLessThan(1);
    expect(1 - adaptExposure(1, 0, 0.2)).toBeGreaterThan(adaptExposure(0, 1, 0.2));
    expect(adaptExposure(0, 1, 1)).toBeCloseTo(adaptExposure(adaptExposure(0, 1, 0.5), 1, 0.5));
  });
});

describe("Polar lights", () => {
  it("draws a primary and secondary curtain for each hemisphere in one mesh", () => {
    const aurora = makeAurora({ value: new Vector3(1, 0, 0) }, { value: 0 });
    const curtains = aurora.geometry.getAttribute("curtain");

    expect(aurora.geometry.instanceCount).toBe(4);
    expect(aurora.material.forceSinglePass).toBe(true);
    expect(Array.from(curtains.array)).toEqual([-1, 0, -1, 1, 1, 0, 1, 1]);

    aurora.geometry.dispose();
    aurora.material.dispose();
  });

  it("frames the night side above the magnetic pole in both seasons", () => {
    for (const y of [-0.4, 0.4]) {
      const sun = new Vector3(1, y, 0.15).normalize();
      const { eye, rotation } = polarPose(sun);
      const direction = new Vector3(0, 0, -1).applyQuaternion(rotation);
      expect(eye.dot(sun)).toBeLessThan(0);
      expect(eye.dot(direction)).toBeLessThan(0);
      expect(eye.cross(direction).length()).toBeCloseTo(1.013, 2);
    }
  });

  it("keeps the aurora continuous through midnight, rewind and repeat playback", () => {
    const midnight = Date.UTC(2026, 11, 20) / 1000;
    const step = auroraPhase(1);
    expect(step).toBeGreaterThan(0);
    expect(auroraPhase(midnight + 1)).toBeCloseTo(step);
    expect(auroraPhase(midnight - 1)).toBeCloseTo(2 * Math.PI - step);
    expect(auroraPhase(-1)).toBeCloseTo(auroraPhase(midnight - 1));
  });
});

describe("Cloud cover", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("uses the previous UTC day and global bounds without a local position", () => {
    const date = observationDay(Date.parse("2027-01-01T00:00Z"));
    expect(date).toBe("2026-12-31");
    const url = new URL(aquaURL(date, "Night"));
    expect(url.searchParams.get("TIME")).toBe(date);
    expect(url.searchParams.get("BBOX")).toBe("-180,-90,180,90");
    expect(url.searchParams.get("LAYERS")).toBe("MODIS_Aqua_Cloud_Fraction_Night");
  });

  it("averages valid passes, keeping missing swaths separate from zero cover", () => {
    const clear = [102, 0, 119, 255],
      overcast = [255, 0, 5, 255],
      gap = [255, 0, 5, 0];
    const a = new Uint8ClampedArray([...clear, ...gap, ...gap, ...clear]);
    const b = new Uint8ClampedArray([...overcast, ...overcast, ...gap, ...gap]);
    expect(combinePasses(a, b)).toBe(0.75);
    expect(a[0]).toBeCloseTo(127, 0);
    expect([...a.slice(4)]).toEqual([255, 255, 0, 255, 0, 0, 0, 255, 0, 255, 0, 255]);
  });

  it("uses a dated packaged observation without any external request offline", async () => {
    vi.stubGlobal("location", { protocol: "file:" });
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const load = vi.spyOn(TextureLoader.prototype, "loadAsync").mockResolvedValue(new Texture());
    const result = await cloudObservation("2027-05-01", new AbortController().signal);
    expect(fetch).not.toHaveBeenCalled();
    expect(result.archived).toBe(true);
    expect(result.date).toBe(archiveDay);
    expect(load).toHaveBeenCalledWith(textureURL("aqua-" + archiveDay.replaceAll("-", "")));
    expect(existsSync("public" + load.mock.calls[0]![0])).toBe(true);
  });
});

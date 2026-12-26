import { describe, expect, it, vi } from "vitest";
import { Vector3 } from "three";
import { createPinia, setActivePinia } from "pinia";
import { globePose, moveCamera, orbitPose } from "../../app/rendering/camera";
import { frameSky, overheadPoint, relative, skySegment } from "../../app/lib/horizon";
import { useTracker } from "../../app/stores/tracker";
import type { Pass, Sample } from "../../app/lib/orbit";

const obs: Sample = {
  lat: 0,
  lon: 0,
  p: [1.067, 0, 0],
  forward: [0, 0, -7.6],
  time: 120000,
  height: 427,
  speed: 7.6,
  az: 359,
  el: 65,
  range: 500,
  lit: true,
};

const pass: Pass = {
  id: 25544,
  start: { ...obs, az: 305, el: 10, time: 0 },
  peak: obs,
  end: { ...obs, az: 34, el: 22, time: 180000 },
  visible: true,
};

describe("Camera travel", () => {
  it("never crosses the globe during a flight to an opposite point", () => {
    const from = globePose(new Vector3(-4, 0, 0));
    const to = orbitPose(obs, "Ahead");

    for (let n = 0; n <= 100; n++) {
      const pose = moveCamera(from, to, n / 100);
      expect(pose.eye.length()).toBeGreaterThan(1);
      expect(pose.rotation.length()).toBeCloseTo(1);
    }

    expect(moveCamera(from, to, 0)).toBe(from);
    expect(moveCamera(from, to, 1)).toBe(to);
  });

  it("centers a chase camera on the craft even for high orbits", () => {
    for (const radius of [1.05, 1.41, 6.6, 20]) {
      const pose = orbitPose({ ...obs, p: [radius, 0, 0] }, "Chase");
      const dir = new Vector3(0, 0, -1).applyQuaternion(pose.rotation);
      expect(dir.dot(pose.spacecraft!.position.clone().sub(pose.eye).normalize())).toBeCloseTo(1);
      expect(pose.eye.length()).toBeGreaterThan(radius);
    }
  });

  it("orbits the spacecraft without rotating the body or rolling the camera upside down", () => {
    const start = orbitPose(obs, "Chase");
    const ship = start.spacecraft!;

    for (const yaw of [0, 90, 180, 270, 360]) {
      for (const pitch of [-180, 0, 45, 180]) {
        const { eye, rotation, spacecraft } = orbitPose(obs, "Chase", yaw, pitch);
        const forward = new Vector3(0, 0, -1).applyQuaternion(rotation);
        const cameraUp = new Vector3(0, 1, 0).applyQuaternion(rotation);

        expect(spacecraft).toEqual(ship);
        expect(eye.distanceTo(ship.position)).toBeCloseTo(start.eye.distanceTo(ship.position), 10);
        expect(forward.dot(ship.position.clone().sub(eye).normalize())).toBeCloseTo(1);
        expect(cameraUp.dot(ship.position)).toBeGreaterThanOrEqual(-1e-10);
      }
    }

    expect(orbitPose(obs, "Chase", 180).eye.distanceTo(start.eye)).toBeGreaterThan(0.0003);
    expect(orbitPose(obs, "Chase", 360).eye.distanceTo(start.eye)).toBeCloseTo(0, 10);
  });

  it("points down at Earth with the top of the frame aligned to the orbit", () => {
    const pose = orbitPose(obs, "Down");
    expect(new Vector3(0, 0, -1).applyQuaternion(pose.rotation).x).toBeCloseTo(-1);
    expect(new Vector3(0, 1, 0).applyQuaternion(pose.rotation).z).toBeCloseTo(-1);
  });
});

describe("Observer views", () => {
  it("crosses north without turning the long way around", () => {
    expect(relative(2, 358)).toBe(4);
    expect(relative(358, 2)).toBe(-4);
    const sky = frameSky(360, 560, 0, 20, 400);
    expect(sky.x(355)).toBeLessThan(180);
    expect(sky.x(5)).toBeGreaterThan(180);
    expect(sky.y(90)).toBe(20);
    expect(sky.y(0)).toBe(400);
  });

  it("keeps east left on a north-up chart and places zenith at center", () => {
    expect(overheadPoint(0, 0, 100)[1]).toBeCloseTo(-100);
    expect(overheadPoint(90, 0, 100)[0]).toBeCloseTo(-100);
    expect(overheadPoint(0, 90, 100)[1]).toBeCloseTo(0);
  });

  it("clips the sky arc to the actual viewing window", () => {
    const result = skySegment(
      [
        { ...obs, time: -5000 },
        { ...obs, time: 175000 },
        { ...obs, time: 190000 },
      ],
      pass,
    );
    expect(result.map((pt) => pt.time)).toEqual([0, 120000, 175000, 180000]);
  });

  it("keeps the pass selected across cameras until returning to live", () => {
    setActivePinia(createPinia());
    const s = useTracker();
    s.observe({ lat: 40, lon: -105 });
    s.previewPass(pass);
    expect(s.mode).toBe("Sky");
    expect(s.time).toBe(pass.peak.time);
    expect(s.rate).toBe(0);
    s.playPass();
    expect(s.time).toBe(pass.start.time);
    expect(s.rate).toBe(12);
    s.changeMode("Ride");
    expect(s.passWindow).toEqual(pass);
    s.realtime();
    expect(s.passWindow).toBeNull();
    expect(s.live).toBe(true);
  });

  it("pauses at either end of a pass without dropping the preview", () => {
    vi.useFakeTimers();
    vi.stubGlobal("document", { hidden: false, addEventListener: vi.fn(), removeEventListener: vi.fn() });
    vi.stubGlobal("fetch", () => new Promise(() => {}));
    setActivePinia(createPinia());
    const s = useTracker();

    try {
      s.start();
      s.observe({ lat: 40, lon: -105 });
      s.previewPass(pass);
      s.playPass();
      vi.advanceTimersByTime(16000);
      expect(s.time).toBe(pass.end.time);
      expect(s.rate).toBe(0);
      s.jump(s.time, -60);
      vi.advanceTimersByTime(3300);
      expect(s.time).toBe(pass.start.time);
      expect(s.rate).toBe(0);
      expect(s.passWindow).toEqual(pass);
      s.observe({ lat: -12, lon: 25 });
      expect(s.passWindow).toBeNull();
    } finally {
      s.stop();
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  });
});

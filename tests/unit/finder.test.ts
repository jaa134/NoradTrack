import type * as Vue from "vue";
import { createPinia, setActivePinia } from "pinia";
import { onBeforeUnmount, ref, shallowRef } from "vue";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { angles } from "../../app/lib/sky";
import { useTracker } from "../../app/stores/tracker";
import { finderDevices } from "../../app/tracking/finderDevices";

vi.mock("vue", async (importOriginal) => ({
  ...(await importOriginal<typeof Vue>()),
  onBeforeUnmount: vi.fn(),
}));

function setup() {
  const s = useTracker();
  s.jump(1000);

  const video = { srcObject: null, play: vi.fn().mockResolvedValue(undefined) };
  const track = { stop: vi.fn(), addEventListener: vi.fn() };
  const feed = { getVideoTracks: () => [track], getTracks: () => [track] };
  const media = vi.fn().mockResolvedValue(feed);
  const permission = vi.fn().mockResolvedValue("granted");

  const events = Object.assign(new EventTarget(), {
    isSecureContext: true,
    DeviceOrientationEvent: { requestPermission: permission },
    setTimeout,
  });

  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia: media } });
  vi.stubGlobal("window", events);
  vi.stubGlobal("screen", { orientation: { angle: 0 } });
  vi.stubGlobal("document", { hidden: false });

  const message = ref(""),
    guided = ref(true),
    offset = ref<number>(),
    az = ref(120);

  const devices = finderDevices({
    s,
    video: shallowRef(video as unknown as HTMLVideoElement),
    message,
    guided,
    offset,
    az,
    el: ref(0),
    request: vi.fn(),
  });

  function orient(alpha: number | null, fields = {}, type = "deviceorientation") {
    events.dispatchEvent(Object.assign(new Event(type), { alpha, absolute: false, beta: 90, gamma: 0 }, fields));
  }

  const heading = () => angles(devices.currentAxes()!.forward).az;
  return { ...devices, media, track, video, s, permission, orient, heading, offset, az, events, guided, message };
}

describe("Finder devices", () => {
  let f: ReturnType<typeof setup>;

  beforeEach(() => {
    vi.useFakeTimers();
    setActivePinia(createPinia());
    f = setup();
  });

  afterEach(() => {
    f.s.$dispose();
    vi.clearAllMocks();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("requests video only on demand and releases a feed that cannot play", async () => {
    expect(f.media).not.toHaveBeenCalled();
    f.video.play.mockRejectedValueOnce(new Error("playback blocked"));
    await f.toggleCamera();
    expect(f.media).toHaveBeenCalledWith({ video: { facingMode: { ideal: "environment" } }, audio: false });
    expect(f.track.stop).toHaveBeenCalledOnce();
    expect(f.video.srcObject).toBeNull();
    expect(f.camera.value).toBe(false);
    expect(f.requesting.value).toBe(false);
    expect(f.s.live).toBe(false);
    expect(f.message.value).toMatch(/unavailable/i);
  });

  it("stops a late camera grant when Finder was closed during the permission prompt", async () => {
    const pending = f.toggleCamera();
    vi.mocked(onBeforeUnmount).mock.lastCall![0]();
    await pending;
    expect(f.track.stop).toHaveBeenCalledOnce();
    expect(f.video.play).not.toHaveBeenCalled();
    expect(f.requesting.value).toBe(false);
  });

  it("restores live time only once the feed plays and responds to device disconnection", async () => {
    await f.toggleCamera();
    expect(f.s.live).toBe(true);
    expect(f.guided.value).toBe(false);
    expect(f.camera.value).toBe(true);
    const [event, stop] = f.track.addEventListener.mock.lastCall!;
    expect(event).toBe("ended");
    stop();
    expect(f.video.srcObject).toBeNull();
    expect(f.camera.value).toBe(false);
  });

  it("keeps manual controls when motion permission is refused", async () => {
    f.permission.mockResolvedValue("denied");
    await f.toggleSensors();
    f.orient(10);
    expect(f.sensors.value).toBe(false);
    expect(f.waiting.value).toBe(false);
    expect(f.message.value).toMatch(/motion access unavailable/i);
  });

  it("times out invalid readings and removes the orientation listener", async () => {
    await f.toggleSensors();
    f.orient(NaN);
    expect(f.waiting.value).toBe(true);
    vi.advanceTimersByTime(4500);
    f.orient(20);
    expect(f.sensors.value).toBe(false);
    expect(f.waiting.value).toBe(false);
    expect(f.message.value).toContain("No orientation signal");
  });

  it("ignores a permission grant after the user cancels Compass", async () => {
    const pending = f.toggleSensors();
    expect(f.status.value).toBe("waiting");
    await f.toggleSensors();
    await pending;
    f.orient(20, { absolute: true });
    expect(f.status.value).toBe("manual");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("uses relative motion for tilt without replacing the manual bearing", async () => {
    await f.toggleSensors();
    f.orient(80, { webkitCompassHeading: 0, webkitCompassAccuracy: -1 });
    expect(f.status.value).toBe("relative");
    expect(f.accuracy.value).toBeUndefined();
    expect(f.message.value).toBe("");
    f.stopSensors();
    expect(f.currentAxes()).toBeUndefined();
    expect(f.az.value).toBe(120);
  });

  it("tracks tilt with no yaw, then accepts a device bearing of zero", async () => {
    await f.toggleSensors();
    f.orient(null, { beta: 114 });
    expect(f.status.value).toBe("tilt");
    expect(angles(f.currentAxes()!.forward).el).toBeCloseTo(24);
    f.align();
    expect(f.offset.value).toBeUndefined();
    f.orient(null, { beta: 114, webkitCompassHeading: 0, webkitCompassAccuracy: 0 });
    expect(f.status.value).toBe("compass");
    expect(f.heading()).toBeCloseTo(0);
  });

  it("keeps a zero-degree alignment distinct from an unreferenced heading", async () => {
    await f.toggleSensors();
    f.orient(0);
    f.align();
    expect(f.offset.value).toBe(0);
    expect(f.status.value).toBe("adjusted");
    f.orient(2);
    expect(f.relativeOnly.value).toBe(false);
    f.resetHeading();
    expect(f.status.value).toBe("relative");
    expect(f.alignmentMessage.value).toBe("");
  });

  it("keeps alignment feedback inside settings and rejects alignment near the zenith", async () => {
    await f.toggleSensors();
    f.orient(50, { beta: 175 });
    f.align();
    expect(f.alignmentMessage.value).toMatch(/horizon/);
    expect(f.message.value).toBe("");
    expect(f.offset.value).toBeUndefined();
  });

  it("automatically replaces relative alignment when the device provides north", async () => {
    await f.toggleSensors();
    f.orient(45);
    f.align();
    expect(f.offset.value).toBe(45);
    expect(f.alignmentMessage.value).toMatch(/aligned/);
    f.orient(30, {}, "deviceorientationabsolute");
    expect(f.offset.value).toBeUndefined();
    expect(f.alignmentMessage.value).toBe("");
    expect(f.status.value).toBe("compass");
    f.orient(60);
    vi.advanceTimersByTime(300);
    expect(f.heading()).toBeCloseTo(330);
    vi.advanceTimersByTime(2000);
    f.orient(60);
    expect(f.status.value).toBe("relative");
    f.orient(120, { absolute: true, webkitCompassHeading: 245, webkitCompassAccuracy: 10 });
    expect(f.heading()).toBeCloseTo(240);
    expect(f.accuracy.value).toBe(10);
    expect(f.status.value).toBe("compass");
  });

  it("accepts a WebKit heading without alpha, reports low accuracy, and recovers", async () => {
    await f.toggleSensors();
    f.orient(null, { webkitCompassHeading: 294, webkitCompassAccuracy: 41 });
    expect(f.status.value).toBe("limited");
    expect(f.accuracy.value).toBe(41);
    expect(f.heading()).toBeCloseTo(294);
    expect(f.message.value).toBe("");
    f.orient(null, { webkitCompassHeading: 294, webkitCompassAccuracy: 8 });
    expect(f.status.value).toBe("compass");
    expect(f.accuracy.value).toBe(8);
    f.align();
    expect(f.status.value).toBe("adjusted");
    f.resetHeading();
    expect(f.heading()).toBeCloseTo(294);
    f.align();
    f.stopSensors();
    expect(f.offset.value).toBeUndefined();
    expect(f.accuracy.value).toBeUndefined();
    expect(f.status.value).toBe("manual");
  });

  it("keeps still devices active and eases back after interrupted readings", async () => {
    await f.toggleSensors();
    f.orient(90, { absolute: true });
    vi.advanceTimersByTime(5000);
    expect(f.status.value).toBe("compass");
    f.orient(90, { absolute: true });
    f.orient(null, { beta: null, gamma: null });
    vi.advanceTimersByTime(1800);
    expect(f.status.value).toBe("interrupted");
    expect(f.heading()).toBeCloseTo(270);
    f.align();
    expect(f.offset.value).toBeUndefined();
    f.orient(45, { absolute: true });
    expect(f.status.value).toBe("compass");
    expect(f.heading()).toBeCloseTo(270);
    vi.advanceTimersByTime(120);
    expect(f.heading()).toBeGreaterThan(270);
    expect(f.heading()).toBeLessThan(315);
    vi.advanceTimersByTime(120);
    expect(f.heading()).toBeCloseTo(315);
  });

  it("applies screen rotation immediately during recovery without changing the bearing", async () => {
    await f.toggleSensors();
    f.orient(90, { absolute: true });
    vi.advanceTimersByTime(500);
    f.orient(60, { absolute: true });
    const portrait = f.currentAxes()!;
    vi.stubGlobal("screen", { orientation: { angle: 90 } });
    f.orient(60, { absolute: true });
    expect(f.heading()).toBeCloseTo(300);
    expect(f.currentAxes()!.up.dot(portrait.up)).toBeCloseTo(0);
  });

  it("detects movement without fresh orientation and cancels pending checks on exit", async () => {
    const rotate = () =>
      f.events.dispatchEvent(Object.assign(new Event("devicemotion"), { rotationRate: { alpha: 24 } }));
    await f.toggleSensors();
    f.orient(15, { absolute: true });
    rotate();
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(150);
    rotate();
    vi.advanceTimersByTime(1650);
    expect(f.status.value).toBe("interrupted");
    f.orient(15, { absolute: true });
    vi.advanceTimersByTime(150);
    rotate();
    expect(vi.getTimerCount()).toBe(1);
    await f.toggleSensors();
    expect(f.az.value).toBeCloseTo(345);
    rotate();
    f.orient(10);
    expect(vi.getTimerCount()).toBe(0);
    expect(f.status.value).toBe("manual");
  });
});

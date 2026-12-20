import type * as Vue from "vue";
import { createPinia, setActivePinia } from "pinia";
import { onBeforeUnmount, ref, shallowRef } from "vue";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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
    offset = ref(0);
  const devices = finderDevices({
    s,
    video: shallowRef(video as unknown as HTMLVideoElement),
    message,
    guided,
    offset,
    az: ref(0),
    el: ref(0),
    request: vi.fn(),
  });
  function orient(alpha: number, absolute = false) {
    events.dispatchEvent(Object.assign(new Event("deviceorientation"), { alpha, absolute, beta: 90, gamma: 0 }));
  }
  return { ...devices, media, track, video, s, permission, orient, offset, guided, message };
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
  it("aligns relative headings, prefers absolute readings and clears calibration on exit", async () => {
    await f.toggleSensors();
    f.orient(45);
    expect(f.calibrate.value).toBe(true);
    f.align();
    expect(f.offset.value).toBe(45);
    expect(f.calibrate.value).toBe(false);
    f.orient(30, true);
    const absolute = f.raw.value;
    f.orient(60);
    expect(f.raw.value).toBe(absolute);
    vi.advanceTimersByTime(5000);
    expect(f.sensors.value).toBe(true);
    f.stopSensors();
    expect(f.raw.value).toBeUndefined();
    expect(f.offset.value).toBe(0);
    f.orient(10, true);
    expect(f.sensors.value).toBe(false);
  });
});

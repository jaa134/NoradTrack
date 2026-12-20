import { ref, shallowRef, onBeforeUnmount, type Ref } from "vue";
import { angles } from "../lib/sky";
import { relative } from "../lib/horizon";
import { smoothAxes, deviceAxes, turnAxes, type Axes } from "../lib/pointing";
import type { useTracker } from "../stores/tracker";
export function finderDevices({
  video,
  az,
  el,
  offset,
  guided,
  message,
  request,
  s,
}: {
  video: Ref<HTMLVideoElement | undefined>;
  az: Ref<number>;
  el: Ref<number>;
  offset: Ref<number>;
  guided: Ref<boolean>;
  message: Ref<string>;
  request: () => void;
  s: ReturnType<typeof useTracker>;
}) {
  const camera = ref(false),
    sensors = ref(false),
    waiting = ref(false),
    calibrate = ref(false),
    requesting = ref(false),
    raw = shallowRef<Axes>();
  onBeforeUnmount(() => {
    closed = true;
  });
  let stream: MediaStream | undefined,
    timeout = 0,
    absolute = false,
    closed = false;
  function stopCamera() {
    stream?.getTracks().forEach((t) => t.stop());
    if (video.value) video.value.srcObject = null;
    camera.value = false;
    stream = undefined;
  }
  async function toggleCamera() {
    message.value = "";
    if (camera.value) {
      stopCamera();
      return;
    }
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      message.value = "Camera unavailable here. Use HTTPS or continue with the sky map.";
      return;
    }
    requesting.value = true;
    try {
      const feed = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" } },
        audio: false,
      });
      if (closed || document.hidden || !video.value) {
        feed.getTracks().forEach((t) => t.stop());
        return;
      }
      stream = feed;
      video.value.srcObject = feed;
      feed.getVideoTracks()[0]?.addEventListener("ended", stopCamera, { once: true });
      await video.value.play();
      if (!stream || closed || document.hidden) {
        stopCamera();
        return;
      }
      s.realtime();
      camera.value = true;
      guided.value = false;
      if (!sensors.value) message.value = "Manual overlay. Match a known direction by dragging or enable Compass.";
    } catch {
      stopCamera();
      message.value = "Camera unavailable. Allow access in your browser or use the sky map.";
    } finally {
      requesting.value = false;
    }
  }
  function stopSensors() {
    clearTimeout(timeout);
    window.removeEventListener("deviceorientationabsolute", orientation as EventListener);
    window.removeEventListener("deviceorientation", orientation);
    if (raw.value) {
      const a = angles(turnAxes(raw.value, offset.value).forward);
      az.value = a.az;
      el.value = a.el;
    }
    sensors.value = waiting.value = calibrate.value = absolute = false;
    raw.value = undefined;
    offset.value = 0;
    request();
  }
  let lastRead = 0,
    lastScreen = 0;
  type Reading = DeviceOrientationEvent & { webkitCompassHeading?: number; webkitCompassAccuracy?: number };
  function orientation(e: Reading) {
    if (e.alpha == null || e.beta == null || e.gamma == null || ![e.alpha, e.beta, e.gamma].every(Number.isFinite))
      return;
    const mac = e.webkitCompassHeading;
    const north = e.absolute || e.type === "deviceorientationabsolute";
    if (absolute && !north) return;
    absolute = north;
    const angle = screen.orientation?.angle ?? (window as Window & { orientation?: number }).orientation ?? 0;
    let next = deviceAxes(e.alpha, e.beta, e.gamma, angle);
    const bearing = mac != null && Number.isFinite(mac) && mac >= 0 && (e.webkitCompassAccuracy ?? 0) >= 0;
    if (!north && bearing) next = turnAxes(next, relative(mac, angles(next.forward).az));
    const now = performance.now();
    raw.value = smoothAxes(lastScreen === angle ? raw.value : undefined, next, now - lastRead);
    lastRead = now;
    lastScreen = angle;
    calibrate.value = (!north && !bearing) || (e.webkitCompassAccuracy ?? 0) > 25;
    clearTimeout(timeout);
    sensors.value = true;
    waiting.value = false;
    guided.value = false;
    request();
  }
  async function toggleSensors() {
    message.value = "";
    if (sensors.value || waiting.value) {
      stopSensors();
      return;
    }
    if (!window.isSecureContext || !window.DeviceOrientationEvent) {
      message.value = "Compass unavailable. Drag or use the arrow keys to aim.";
      return;
    }
    waiting.value = true;
    try {
      const device = window.DeviceOrientationEvent as typeof DeviceOrientationEvent & {
        requestPermission?: (absolute?: boolean) => Promise<string>;
      };
      if (device.requestPermission && (await device.requestPermission(true)) !== "granted") throw Error();
      if (closed || !waiting.value || document.hidden) return;
      window.addEventListener("deviceorientationabsolute", orientation as EventListener);
      window.addEventListener("deviceorientation", orientation);
      timeout = window.setTimeout(() => {
        stopSensors();
        message.value = "No orientation signal. Drag to aim manually.";
      }, 4500);
    } catch {
      stopSensors();
      message.value = "Motion access unavailable. Drag to aim manually.";
    }
  }
  function align() {
    if (!raw.value) return;
    if (Math.abs(angles(raw.value.forward).el) > 70) {
      message.value = "Lower the phone toward the horizon and face north before aligning.";
      return;
    }
    offset.value = Math.round(relative(0, angles(raw.value.forward).az));
    calibrate.value = false;
    message.value = "North aligned. Adjust the heading if the compass drifts.";
  }

  return {
    raw,
    camera,
    sensors,
    waiting,
    calibrate,
    requesting,
    toggleCamera,
    stopCamera,
    toggleSensors,
    stopSensors,
    align,
  };
}

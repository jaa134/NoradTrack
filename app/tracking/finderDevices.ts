import { computed, ref, shallowRef, onBeforeUnmount, type Ref } from "vue";
import { angles } from "../lib/sky";
import { relative } from "../lib/horizon";
import { blendAxes, smoothAxes, deviceAxes, turnAxes, type Axes } from "../lib/pointing";
import type { useTracker } from "../stores/tracker";

type Reading = DeviceOrientationEvent & { webkitCompassHeading?: number; webkitCompassAccuracy?: number };

type Sample = { axes: Axes; reference: "compass" | "relative" | "tilt"; accuracy?: number };
const signalGap = 1800;

function orientationSample(e: Reading, screenAngle: number): Sample | undefined {
  const { alpha, beta, gamma, webkitCompassHeading: heading, webkitCompassAccuracy: accuracy } = e;
  if (beta == null || gamma == null || !Number.isFinite(beta) || !Number.isFinite(gamma)) return;
  if (alpha != null && !Number.isFinite(alpha)) return;
  const axes = deviceAxes(alpha ?? 0, beta, gamma, screenAngle);
  const validAccuracy = accuracy == null || (Number.isFinite(accuracy) && accuracy >= 0);

  if (alpha != null && (e.absolute || e.type === "deviceorientationabsolute")) {
    return { axes, reference: "compass", accuracy: validAccuracy ? accuracy : undefined };
  }

  if (heading != null && Number.isFinite(heading) && heading >= 0 && heading < 360 && validAccuracy) {
    return { axes: turnAxes(axes, relative(heading, angles(axes.forward).az)), reference: "compass", accuracy };
  }

  // Tilt is independent of yaw. A missing alpha cannot be calibrated by facing north.
  return { axes, reference: alpha == null ? "tilt" : "relative" };
}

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
  offset: Ref<number | undefined>;
  guided: Ref<boolean>;
  message: Ref<string>;
  request: () => void;
  s: ReturnType<typeof useTracker>;
}) {
  const camera = ref(false);
  const interrupted = ref(false);

  const waiting = ref(false);
  const alignmentMessage = ref("");
  const requesting = ref(false);
  const reading = shallowRef<Sample>();

  onBeforeUnmount(() => {
    closed = true;
  });

  let stream: MediaStream | undefined,
    timeout = 0,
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
      if (!sensors.value) message.value = "Drag to aim or enable Compass.";
    } catch {
      stopCamera();
      message.value = "Camera unavailable. Allow access in your browser or use the sky map.";
    } finally {
      requesting.value = false;
    }
  }

  const sensors = computed(() => !!reading.value);
  const accuracy = computed(() => reading.value?.accuracy);
  const canAlign = computed(() => sensors.value && reading.value?.reference !== "tilt");
  const relativeOnly = computed(() => sensors.value && reading.value?.reference !== "compass" && offset.value == null);
  const status = computed(() => {
    if (waiting.value) return "waiting";
    if (!sensors.value) return "manual";
    if (interrupted.value) return "interrupted";
    if (relativeOnly.value) return canAlign.value ? "relative" : "tilt";
    if ((accuracy.value ?? 0) > 25) return "limited";
    return offset.value == null ? "compass" : "adjusted";
  });

  let session = 0;
  let lastRead = 0;
  let lastScreen = 0;
  let recovery: { from: Axes; start: number } | undefined;

  function currentAxes() {
    if (!reading.value) return;
    const { axes: raw } = reading.value;
    const axes = offset.value == null ? raw : turnAxes(raw, offset.value);

    if (recovery) {
      const progress = (performance.now() - recovery.start) / 240;

      if (progress < 1) {
        request();
        return blendAxes(recovery.from, axes, progress * (2 - progress));
      }

      recovery = undefined;
    }

    return axes;
  }

  function resetHeading() {
    offset.value = undefined;
    alignmentMessage.value = "";
    recovery = undefined;
    request();
  }

  function stopSensors() {
    session++;
    clearTimeout(timeout);
    timeout = 0;
    window.removeEventListener("deviceorientationabsolute", orientation as EventListener);
    window.removeEventListener("deviceorientation", orientation);
    window.removeEventListener("devicemotion", motion);
    const axes = currentAxes();

    if (axes && !relativeOnly.value) {
      const a = angles(axes.forward);
      az.value = a.az;
      el.value = a.el;
    }

    waiting.value = interrupted.value = false;
    reading.value = undefined;
    resetHeading();
  }

  // A stationary phone may send no events. Only flag a stalled feed when
  // readings become invalid or independent rotation data shows movement.
  function checkInterruption() {
    if (!reading.value || interrupted.value || timeout) return;

    timeout = window.setTimeout(
      () => {
        interrupted.value = true;
        timeout = 0;
        request();
      },
      // Allow the next orientation event to catch up after a long pause at rest.
      Math.max(200, signalGap - (performance.now() - lastRead)),
    );
  }

  function motion(event: DeviceMotionEvent) {
    // Orientation and motion events can arrive a few frames apart during a pan.
    if (performance.now() - lastRead < 100) return;
    const rate = event.rotationRate;
    if (rate && Math.hypot(rate.alpha ?? 0, rate.beta ?? 0, rate.gamma ?? 0) > 8) checkInterruption();
  }

  function orientation(e: Reading) {
    const angle = screen.orientation?.angle ?? (window as Window & { orientation?: number }).orientation ?? 0;
    const sample = orientationSample(e, angle);

    if (!sample) {
      checkInterruption();
      return;
    }

    const now = performance.now();
    const gap = now - lastRead;
    const previous = reading.value;
    // Some browsers send a second, relative stream alongside compass events.
    if (previous?.reference === "compass" && sample.reference !== "compass" && gap < signalGap) return;

    if (previous?.reference !== sample.reference) {
      const from = offset.value != null ? currentAxes() : undefined;
      resetHeading();
      if (from && sample.reference === "compass" && angle === lastScreen) recovery = { from, start: now };
    } else if (angle !== lastScreen) {
      recovery = undefined;
    } else if (interrupted.value || gap > 350) {
      recovery = { from: currentAxes()!, start: now };
    } else {
      sample.axes = smoothAxes(previous.axes, sample.axes, gap);
    }

    reading.value = sample;
    lastRead = now;
    lastScreen = angle;
    clearTimeout(timeout);
    timeout = 0;
    waiting.value = interrupted.value = guided.value = false;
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

    const id = ++session;
    waiting.value = true;

    try {
      const device = window.DeviceOrientationEvent as typeof DeviceOrientationEvent & {
        requestPermission?: (absolute?: boolean) => Promise<string>;
      };
      if (device.requestPermission && (await device.requestPermission(true)) !== "granted") throw Error();
      if (closed || id !== session || document.hidden) return;
      window.addEventListener("deviceorientationabsolute", orientation as EventListener);
      window.addEventListener("deviceorientation", orientation);
      window.addEventListener("devicemotion", motion);

      timeout = window.setTimeout(() => {
        stopSensors();
        message.value = "No orientation signal. Drag to aim manually.";
      }, 4500);
    } catch {
      if (closed || id !== session) return;
      stopSensors();
      message.value = "Motion access unavailable. Drag to aim manually.";
    }
  }

  function align() {
    if (!reading.value || !canAlign.value || interrupted.value) return;
    const { az, el } = angles(reading.value.axes.forward);

    if (Math.abs(el) > 70) {
      alignmentMessage.value = "Lower your phone toward the horizon before aligning.";
      return;
    }

    recovery = undefined;
    offset.value = Math.round(relative(0, az));
    alignmentMessage.value = "North aligned for this session.";
    request();
  }

  return {
    currentAxes,
    camera,
    sensors,
    waiting,
    status,
    accuracy,
    relativeOnly,
    canAlign,
    alignmentMessage,
    requesting,
    toggleCamera,
    stopCamera,
    toggleSensors,
    stopSensors,
    align,
    resetHeading,
  };
}

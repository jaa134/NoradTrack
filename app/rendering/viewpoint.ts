import * as T from "three";
import type { Ref } from "vue";
import { skyRotation, type moonAt } from "../lib/sky";
import type { useTracker } from "../stores/tracker";
import { globePose, orbitPose, moveCamera, type Pose, type Lens } from "./camera";

const north = new T.Vector3(0, 1, 0);
const shotSeconds = 15;
const transitionSeconds = 5;

export function createViewpoint({
  s,
  camera,
  aim,
  lunar,
  reduced,
  geoPosition,
  canTour,
}: {
  s: ReturnType<typeof useTracker>;
  camera: T.PerspectiveCamera;
  aim: Ref<{ yaw: number; pitch: number }>;
  lunar: Ref<ReturnType<typeof moonAt>>;
  reduced: MediaQueryList;
  geoPosition: T.Vector3;
  canTour: boolean;
}) {
  function flightPose(lens: Lens = s.lens, yaw = aim.value.yaw, pitch = aim.value.pitch) {
    const detail = s.detail;
    if (!detail) return null;

    // Anchor the camera to simulated time, independent of worker latency.
    const delay = T.MathUtils.clamp(Date.now() - s.now, 0, 150);
    const elapsed = s.rate ? (s.time + delay * s.rate - detail.time) / 1000 : 0;
    return orbitPose(detail, lens, yaw, pitch, elapsed);
  }

  function lunarPose(): Pose {
    const moon = lunar.value.pos.clone().applyMatrix4(skyRotation(s.time));
    const eye = moon.clone().setLength(moon.length() - 1.18);
    const rotation = new T.Quaternion().setFromRotationMatrix(new T.Matrix4().lookAt(eye, moon, north));
    return { eye, rotation, fov: Math.max(43, (2 * Math.atan(0.34 / camera.aspect) * 180) / Math.PI) };
  }

  function tourGlobe(seconds: number) {
    const eye = geoPosition
      .clone()
      .setLength(3.4 / Math.min(1, camera.aspect))
      .applyAxisAngle(north, (seconds * Math.PI) / 30);

    return globePose(eye);
  }

  function tourShot(index: number, seconds: number): Pose {
    switch (index) {
      case 1:
        return flightPose("Chase", reduced.matches ? 0 : Math.sin(seconds * 0.18) * 28, 0)!;
      case 2:
        return flightPose("Ahead", reduced.matches ? 0 : Math.cos(seconds * 0.15) * 32, 0)!;
      case 3:
        return lunarPose();
      default:
        return tourGlobe(seconds);
    }
  }

  function tour(now: number, tourStart: number): Pose {
    const elapsed = ((now - tourStart) / 1000) % (4 * shotSeconds);
    const index = Math.floor(elapsed / shotSeconds);
    const seconds = reduced.matches ? index * shotSeconds : elapsed;
    if (!canTour || !s.detail) return tourGlobe(seconds);

    // Compute the next shot only during the move between the two cameras.
    const current = tourShot(index, seconds);
    const remaining = (index + 1) * shotSeconds - seconds;
    if (remaining >= transitionSeconds) return current;

    const next = tourShot(index + 1, seconds);
    return moveCamera(current, next, 1 - remaining / transitionSeconds);
  }

  return { flightPose, lunarPose, tour };
}

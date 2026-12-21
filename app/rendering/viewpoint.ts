import * as T from "three";
import type { Ref } from "vue";
import { skyRotation, type moonAt } from "../lib/sky";
import type { useTracker } from "../stores/tracker";
import { globePose, orbitPose, moveCamera, type Pose, type Lens } from "./camera";

export function createViewpoint({
  s,
  camera,
  aim,
  refreshModel,
  keyLight,
  lunar,
  reduced,
  geoPosition,
  canTour,
}: {
  s: ReturnType<typeof useTracker>;
  camera: T.PerspectiveCamera;
  aim: Ref<{ yaw: number; pitch: number }>;
  refreshModel: () => T.Object3D;
  keyLight: T.DirectionalLight;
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
    const pose = orbitPose(detail, lens, yaw, pitch, elapsed);

    const ship = refreshModel();
    ship.position.copy(pose.hull);
    ship.quaternion.copy(pose.vehicle);
    ship.scale.setScalar(0.0000105 * Math.min(1, camera.aspect * 1.06));
    keyLight.intensity = detail.lit ? 3.4 : 0.32;
    return pose;
  }

  function lunarPose(): Pose {
    const moon = lunar.value.pos.clone().applyMatrix4(skyRotation(s.time));
    const eye = moon.clone().setLength(moon.length() - 1.18);
    const rotation = new T.Quaternion().setFromRotationMatrix(
      new T.Matrix4().lookAt(eye, moon, new T.Vector3(0, 1, 0)),
    );
    return { eye, rotation, fov: Math.max(43, (2 * Math.atan(0.34 / camera.aspect) * 180) / Math.PI) };
  }

  function tour(now: number, tourStart: number) {
    const sec = ((now - tourStart) / 1000) % 60;
    const t = reduced.matches ? Math.floor(sec / 15) * 15 : sec;

    const globe = globePose(
      geoPosition
        .clone()
        .setLength(3.4 / Math.min(1, camera.aspect))
        .applyAxisAngle(new T.Vector3(0, 1, 0), (t * Math.PI) / 30),
    );

    const chase = flightPose("Chase", reduced.matches ? 0 : Math.sin(t * 0.18) * 28, 0);
    if (!chase || !canTour) return { pose: globe, chase: false };
    const ahead = flightPose("Ahead", reduced.matches ? 0 : Math.cos(t * 0.15) * 32, 0)!;
    const moon = lunarPose();

    const poses = [globe, chase, ahead, moon, globe];
    const i = Math.min(3, Math.floor(t / 15));
    const amount = reduced.matches ? 0 : Math.max(0, (t - 15 * i - 10) / 5);
    return { pose: moveCamera(poses[i]!, poses[i + 1]!, amount), chase: i === 1 && amount === 0 };
  }

  return { flightPose, lunarPose, tour };
}

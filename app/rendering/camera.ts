import { Matrix4, Quaternion, Vector3, MathUtils } from "three";
import type { Sample } from "../lib/orbit";
import { R, rad } from "../lib/orbit";

export type Lens = "Ahead" | "Down" | "Chase";
export type SpacecraftPose = { position: Vector3; orientation: Quaternion };
export type Pose = { eye: Vector3; rotation: Quaternion; fov: number; spacecraft?: SpacecraftPose };

export const globeFov = 42;

const center = new Vector3(),
  north = new Vector3(0, 1, 0);

const axes = (eye: Vector3, aim: Vector3, up: Vector3) =>
  new Quaternion().setFromRotationMatrix(new Matrix4().lookAt(eye, aim, up));

const small = new Vector3(1, 0, 0);

// Aim just below the horizon at any orbital altitude.
export function flightTilt(radius: number) {
  return Math.min(Math.PI / 2, Math.acos(Math.min(1, 1 / radius)) + 0.135);
}

export function globePose(eye: Vector3): Pose {
  return { eye: eye.clone(), rotation: axes(eye, center, north), fov: globeFov };
}

export function orbitPose(pt: Sample, lens: Lens, yaw = 0, pitch = 0, elapsed = 0): Pose {
  // A short extrapolation between worker updates. The supplied velocity is inertial
  // in Earth-fixed axes, so turn the position back by the Earth's rotation.
  const eye = new Vector3(...pt.p),
    v = new Vector3(...pt.forward);

  // Hold the gravitational coefficient fixed over the short interval. This
  // includes curvature even at 300× playback, where a tick spans 36 seconds.
  if (elapsed) {
    const dt = MathUtils.clamp(elapsed, -60, 60);
    const omega = Math.sqrt(398600.4418 / (eye.length() * R) ** 3);
    const cos = Math.cos(dt * omega),
      sin = Math.sin(dt * omega);
    const start = eye.clone();

    eye
      .multiplyScalar(cos)
      .addScaledVector(v, sin / (omega * R))
      .applyAxisAngle(north, -7.292115e-5 * dt);

    v.multiplyScalar(cos)
      .addScaledVector(start, -sin * omega * R)
      .applyAxisAngle(north, -7.292115e-5 * dt);
  }

  const radius = eye.length();
  const up = eye.clone().normalize();
  const forward = v.addScaledVector(up, -v.dot(up)).normalize();
  const vehicle = axes(center, forward, up);

  const tilt = lens === "Down" ? Math.PI / 2 : flightTilt(radius);
  let elevation = pitch * rad - tilt;

  if (lens === "Chase") {
    yaw += 24;
    // Keep the view upright even if the satellite changes altitude mid-drag.
    elevation = MathUtils.clamp(elevation, -Math.PI / 2, Math.PI / 2);
  }

  const rotation = lens === "Chase" ? vehicle.clone() : vehicle;
  rotation.multiply(new Quaternion().setFromAxisAngle(north, -yaw * rad));
  rotation.multiply(new Quaternion().setFromAxisAngle(small, elevation));

  const pose: Pose = { eye, rotation, fov: lens === "Down" ? 64 : 55 };

  if (lens === "Chase") {
    // The craft stays at the orbital position while the camera orbits it.
    pose.spacecraft = { position: eye.clone(), orientation: vehicle };
    eye.addScaledVector(new Vector3(0, 0, 1).applyQuaternion(rotation), 0.00024);
  }

  return pose;
}

// Transport each endpoint's orientation into the moving local frame. The
// interpolated eye follows a great circle even for targets on opposite sides.
export function moveCamera(a: Pose, b: Pose, fraction: number): Pose {
  if (fraction <= 0) return a;
  if (fraction >= 1) return b;

  const t = MathUtils.smootherstep(fraction, 0, 1);
  const radial = a.eye.clone().normalize(),
    dest = b.eye.clone().normalize();
  const arc = new Quaternion().setFromUnitVectors(radial, dest);
  const turn = new Quaternion().slerp(arc, t);
  const orientation = arc.clone().invert().multiply(b.rotation);
  const rotation = turn.clone().multiply(a.rotation.clone().slerp(orientation, t));

  const r0 = a.eye.length(),
    r1 = b.eye.length();
  const distance = Math.exp(MathUtils.lerp(Math.log(r0), Math.log(r1), t));
  const lift = Math.max(0, 0.8 - radial.dot(dest)) * 0.45 * Math.sin(Math.PI * t) ** 2;
  const eye = radial.applyQuaternion(turn).multiplyScalar(distance + lift);
  return { eye, rotation, fov: MathUtils.lerp(a.fov, b.fov, t) };
}

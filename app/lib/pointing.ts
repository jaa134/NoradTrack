import { Vector3, Matrix4, Quaternion } from "three";
import { direction, angles } from "./sky";
import { rad } from "./orbit";
export type Axes = { right: Vector3; up: Vector3; forward: Vector3 };
export function manualAxes(az: number, el: number): Axes {
  const forward = direction(az, el),
    right = direction(az + 90, 0);
  return { forward, right, up: right.clone().cross(forward) };
}
// W3C intrinsic Z-X'-Y'' rotation, then correct the basis for display rotation.
// Local coordinates are east, north, up. The rear camera looks along device -Z.
export function deviceAxes(alpha: number, beta: number, gamma: number, screen: number): Axes {
  const m = new Matrix4()
    .makeRotationZ(alpha * rad)
    .multiply(new Matrix4().makeRotationX(beta * rad))
    .multiply(new Matrix4().makeRotationY(gamma * rad))
    .multiply(new Matrix4().makeRotationZ(-screen * rad));
  return {
    forward: new Vector3(0, 0, -1).applyMatrix4(m),
    right: new Vector3(1, 0, 0).applyMatrix4(m),
    up: new Vector3(0, 1, 0).applyMatrix4(m),
  };
}
// Interpolate complete camera orientations to avoid wrapping at north or
// introducing skew near the zenith. Reset after loss of signal or rotation.
export function smoothAxes(previous: Axes | undefined, next: Axes, dt: number): Axes {
  if (!previous || dt > 350 || dt < 0) return next;
  const q = (axes: Axes) =>
    new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(axes.right, axes.up, axes.forward.clone().negate()));
  const start = q(previous),
    end = q(next);
  const delta = start.angleTo(end);
  if (delta > 1.3) return next;
  const tau = delta > 0.14 ? 32 : 90;
  const turn = start.slerp(end, 1 - Math.exp(-Math.max(4, dt) / tau));
  return {
    forward: new Vector3(0, 0, -1).applyQuaternion(turn),
    right: new Vector3(1, 0, 0).applyQuaternion(turn),
    up: new Vector3(0, 1, 0).applyQuaternion(turn),
  };
}
export function turnAxes(a: Axes, heading: number) {
  const z = new Vector3(0, 0, 1);
  const rotate = (v: Vector3) => v.clone().applyAxisAngle(z, -heading * rad);
  return { forward: rotate(a.forward), right: rotate(a.right), up: rotate(a.up) };
}
export function viewProjection(a: Axes, w: number, h: number, field: number) {
  const focal = Math.max(w, h) / (2 * Math.tan((field * rad) / 2));
  function locate(v: Vector3) {
    const x = v.dot(a.right),
      y = -v.dot(a.up),
      z = v.dot(a.forward);
    const screenX = w / 2 + (focal * x) / Math.max(z, 1e-6),
      screenY = h / 2 + (focal * y) / Math.max(z, 1e-6);
    const distance = Math.acos(Math.max(-1, Math.min(1, z))) / rad;
    return { x: screenX, y: screenY, z, distance, arrow: Math.atan2(y, x) };
  }
  return { locate, aim: angles(a.forward) };
}

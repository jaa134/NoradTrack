import * as T from "three";
import type { Pose } from "./camera";
import vertexShader from "./shaders/aurora.vert.glsl?raw";
import fragmentShader from "./shaders/aurora.frag.glsl?raw";

const magneticNorth = new T.Vector3(0.058, 0.985, 0.16).normalize();
const cycleSeconds = 12 * 60;

// Every wave uses an integer multiple of this phase. Wrapping it keeps the
// shader inputs small and the animation continuous in either playback direction.
export function auroraPhase(seconds: number) {
  return T.MathUtils.euclideanModulo(seconds, cycleSeconds) * ((2 * Math.PI) / cycleSeconds);
}

// Look along the atmospheric limb from the darker magnetic hemisphere.
export function polarPose(sun: T.Vector3): Pose {
  const pole = magneticNorth.clone();
  if (pole.dot(sun) > 0) pole.negate();

  const midnight = sun.clone().addScaledVector(pole, -sun.dot(pole)).normalize().negate();

  function directionFromPole(angle: number) {
    return pole.clone().multiplyScalar(Math.cos(angle)).addScaledVector(midnight, Math.sin(angle));
  }

  // Radii are in Earth units. The line of sight is tangent to the limb.
  const eyeAngle = 0.67;
  const eyeRadius = 1.165;
  const limbRadius = 1.013;
  const tangentAngle = Math.acos(limbRadius / eyeRadius);

  const up = directionFromPole(eyeAngle);
  const eye = up.clone().multiplyScalar(eyeRadius);
  const aim = directionFromPole(eyeAngle - tangentAngle).multiplyScalar(limbRadius);
  const rotation = new T.Quaternion().setFromRotationMatrix(new T.Matrix4().lookAt(eye, aim, up));

  return { eye, rotation, fov: 32 };
}

function curtainGeometry() {
  const strip = new T.PlaneGeometry(1, 1, 768, 1);
  const geometry = new T.InstancedBufferGeometry();
  geometry.setIndex(strip.index);
  geometry.setAttribute("position", strip.getAttribute("position"));
  geometry.setAttribute("uv", strip.getAttribute("uv"));

  // One draw for both ovals. Each pair identifies the hemisphere sign
  // and whether this is the fainter, independently moving curtain.
  const south = [-1, 0, -1, 1];
  const north = [1, 0, 1, 1];
  const curtains = new T.InstancedBufferAttribute(new Float32Array([...south, ...north]), 2);

  geometry.setAttribute("curtain", curtains);
  geometry.instanceCount = curtains.count;
  return geometry;
}

export function makeAurora(sunDirection: T.IUniform<T.Vector3>, phase: T.IUniform<number>) {
  const material = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
    blending: T.AdditiveBlending,
    forceSinglePass: true,
    uniforms: { sunDirection, phase, magneticNorth: { value: magneticNorth } },
    vertexShader,
    fragmentShader,
  });

  // The vertex shader bends the strip beyond its original bounding box.
  const aurora = new T.Mesh(curtainGeometry(), material);
  aurora.frustumCulled = false;
  aurora.renderOrder = 3;
  return aurora;
}

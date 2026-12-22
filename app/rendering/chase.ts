import * as T from "three";
import type { SpacecraftPose } from "./camera";
import { sunVisibility } from "./solarDisc";
import { makeSpacecraft, type Model } from "./spacecraft";

const shadowIntensity = 0.32;
const sunlitIntensity = 3.4;

export function createChaseModel(scene: T.Scene, sunlight: T.DirectionalLight) {
  const toEarth = new T.Vector3();
  let current: Model | undefined;
  let ship: ReturnType<typeof makeSpacecraft> | undefined;

  // Keep one model for quick camera switches. The scene owns the last
  // mesh at teardown, so only dispose models replaced during the session.
  function modelForChase(model: Model) {
    if (ship && current === model) return ship;

    if (ship) {
      scene.remove(ship);
      ship.geometry.dispose();
      ship.material.dispose();
    }

    ship = makeSpacecraft(model);
    current = model;
    scene.add(ship);
    return ship;
  }

  function update(pose: SpacecraftPose | undefined, model: Model, aspect: number) {
    if (!pose) {
      if (ship) ship.visible = false;
      return;
    }

    const mesh = modelForChase(model);
    mesh.visible = true;
    mesh.position.copy(pose.position);
    mesh.quaternion.copy(pose.orientation);
    mesh.rotateZ(-0.055);
    mesh.scale.setScalar(0.0000105 * Math.min(1, aspect * 1.06));

    // Sample the current orbital position so eclipse light follows the
    // simulation clock, even between worker frames or during rewind.
    toEarth.copy(pose.position).negate();
    const visible = sunVisibility(sunlight.position, toEarth, 1);
    sunlight.intensity = T.MathUtils.lerp(shadowIntensity, sunlitIntensity, visible);
  }

  return { update };
}

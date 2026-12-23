import * as T from "three";
import type { SpacecraftPose } from "../camera";
import type { makeGlobe } from "../globe";
import { sunVisibility } from "../solarDisc";
import reflection from "../shaders/spacecraft.glsl?raw";
import type { ModelQuality } from "./catalog";

export type EarthUniforms = ReturnType<typeof makeGlobe>["uniforms"];

const shadowSize = { compact: 512, standard: 1024, high: 2048 };
const sunlitIntensity = 3.4;
const eclipseIntensity = 0.32;

export function sunlightIntensity(sunDirection: T.Vector3, toEarth: T.Vector3) {
  const visible = sunVisibility(sunDirection, toEarth, 1);
  return T.MathUtils.lerp(eclipseIntensity, sunlitIntensity, visible);
}

export function createChaseLighting(scene: T.Scene, earth: EarthUniforms) {
  const position = new T.Vector3();
  const sunlight = new T.DirectionalLight(0xfff5e2);
  const fill = new T.HemisphereLight(0x88bcff, 0xc6ddff, 1.2);
  scene.add(sunlight, fill);

  const shadow = sunlight.shadow;
  shadow.camera = new T.OrthographicCamera(-8, 8, 8, -8, 1, 35);
  shadow.normalBias = 0.012;
  shadow.bias = -0.00025;
  shadow.autoUpdate = false;

  const lastOrientation = new T.Quaternion();
  const lastSun = new T.Vector3();

  function releaseShadow() {
    if (!shadow.map) return;
    shadow.dispose();
    shadow.map = null;
  }

  function prepare(root: T.Group) {
    prepareSpacecraft(root, earth, position);
    releaseShadow();
  }

  function updateShadow(quality: ModelQuality, pose: SpacecraftPose) {
    const size = shadowSize[quality];

    if (shadow.mapSize.x !== size) {
      releaseShadow();
      shadow.mapSize.setScalar(size);
    }

    // Orbiting the camera or zooming while paused never moves the shadows.
    shadow.needsUpdate = !shadow.map || !lastOrientation.equals(pose.orientation) || !lastSun.equals(sunlight.position);
    lastOrientation.copy(pose.orientation);
    lastSun.copy(sunlight.position);
  }

  function update(pose: SpacecraftPose, quality?: ModelQuality) {
    position.copy(pose.position);
    const sun = earth.sunDirection.value;
    const toEarth = fill.position.copy(position).negate();
    sunlight.intensity = sunlightIntensity(sun, toEarth);
    sunlight.position.copy(sun).multiplyScalar(18);
    fill.position.normalize();

    if (quality) updateShadow(quality, pose);
    else releaseShadow();
  }

  function setShadows(enabled: boolean) {
    sunlight.castShadow = enabled;
    // Preserve a little blue fill in eclipse so the silhouette is readable.
    fill.intensity = enabled ? T.MathUtils.lerp(2.7, 1.6, sunlight.intensity / sunlitIntensity) : 1.2;
  }

  return { prepare, update, setShadows, releaseShadow };
}

function prepareSpacecraft(root: T.Object3D, earth: EarthUniforms, position: T.Vector3) {
  const { day, weather, drift, cloudAmount, technical, sunDirection } = earth;

  root.traverse((part) => {
    if (!(part instanceof T.Mesh)) return;
    part.castShadow = part.receiveShadow = true;

    const materials = Array.isArray(part.material) ? part.material : [part.material];

    for (const material of materials) {
      if (!(material instanceof T.MeshStandardMaterial)) continue;

      if (material.map) material.map.anisotropy = 4;

      material.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, {
          day,
          weather,
          drift,
          cloudAmount,
          technical,
          sunDirection,
          orbitalPosition: { value: position },
        });

        shader.fragmentShader = shader.fragmentShader
          .replace("#include <common>", `#include <common>\n${reflection}`)
          .replace(
            "#include <opaque_fragment>",
            `
            vec3 reflected = reflectedEarthLight(vViewPosition, normal, material.specularColor, roughnessFactor);
            outgoingLight = spacecraftLight(totalDiffuse + totalEmissiveRadiance, totalSpecular, reflected);
            #include <opaque_fragment>
          `,
          );
      };
    }
  });
}

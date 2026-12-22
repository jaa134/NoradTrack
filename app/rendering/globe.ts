import * as T from "three";
import { atmosphereFragment } from "./atmosphere";
import { makeAurora } from "./aurora";
import { cloudNoise } from "./clouds";
import { tileBudget, tileGrid } from "./terrain/grid";
import type { TerrainCache } from "./terrain/cache";
import cloudFragment from "./shaders/clouds.frag.glsl?raw";
import cloudCoverage from "./shaders/cloudCoverage.glsl?raw";
import globeVertex from "./shaders/globe.vert.glsl?raw";
import globeFragment from "./shaders/globe.frag.glsl?raw";
import lightning from "./shaders/lightning.glsl?raw";
import surfaceSampling from "./shaders/surface.glsl?raw";

const shellVertex = `
varying vec3 world;

void main() {
  world = (modelMatrix * vec4(position, 1.0)).xyz;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const surfaceDefines = {
  TILE_SIZE: tileGrid.tileSize,
  TILE_SLOTS: tileBudget.high,
  MAX_TEXELS_PER_PIXEL: tileGrid.maxTexelsPerPixel,
};

const volumeFragment = [cloudCoverage, lightning, cloudFragment].join("\n");
const surfaceFragment = [cloudCoverage, lightning, surfaceSampling, globeFragment].join("\n");

export function makeGlobe(
  textures: Record<"earth" | "night" | "atlas" | "clouds" | "height", T.Texture>,
  terrain: TerrainCache,
) {
  const noise = cloudNoise();
  const uniforms = {
    ...terrain.uniforms,
    day: { value: textures.earth },
    night: { value: textures.night },
    atlas: { value: textures.atlas },
    heightMap: { value: textures.height },
    relief: { value: 1 },
    technical: { value: 0 },

    sunDirection: { value: new T.Vector3(0, 0, 1) },
    lighting: { value: 1 },
    atmosphere: { value: 1 },
    auroraPhase: { value: 0 },

    weather: { value: textures.clouds },
    observations: { value: textures.clouds },
    observed: { value: 0 },
    noiseField: { value: noise },
    steps: { value: 6 },
    cloudAmount: { value: 1 },
    drift: { value: 0 },
    stormTime: { value: 0 },
    storms: { value: 0 },
    volume: { value: 1 },
  };

  const material = new T.ShaderMaterial({
    uniforms,
    defines: surfaceDefines,
    vertexShader: globeVertex,
    fragmentShader: surfaceFragment,
  });

  const globe = new T.Mesh(new T.SphereGeometry(1, 320, 192), material);

  const haze = new T.Mesh(
    new T.SphereGeometry(1.024, 192, 120),
    new T.ShaderMaterial({
      uniforms,
      transparent: true,
      side: T.BackSide,
      depthWrite: false,
      blending: T.AdditiveBlending,
      vertexShader: shellVertex,
      fragmentShader: atmosphereFragment,
    }),
  );

  const clouds = new T.Mesh(
    new T.SphereGeometry(1.00235, 320, 192),
    new T.ShaderMaterial({
      uniforms,
      transparent: true,
      depthWrite: false,
      vertexShader: shellVertex,
      fragmentShader: volumeFragment,
    }),
  );

  const aurora = makeAurora(uniforms.sunDirection, uniforms.auroraPhase);
  haze.renderOrder = -0.9;
  clouds.renderOrder = -0.8;
  globe.add(haze, clouds, aurora);

  return { globe, uniforms, haze, clouds, aurora, noise };
}

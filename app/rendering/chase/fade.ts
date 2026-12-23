import * as T from "three";
import loadingColor from "../shaders/spacecraftPreview.glsl?raw";

// Only the basic mesh uses this shader. A zero wave time gives a steady tint
// for reduced motion, and a zero tint restores normal lighting on failure.
export function createPreviewTint() {
  const preview = new T.Vector2();
  let material: T.MeshStandardMaterial | undefined;

  function apply(target: T.MeshStandardMaterial, tint: number, seconds: number) {
    preview.set(tint, seconds);
    if (material === target) return;
    material = target;

    target.onBeforeCompile = (shader) => {
      shader.uniforms.preview = { value: preview };

      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", `#include <common>\n${loadingColor}`)
        .replace(
          "#include <colorspace_fragment>",
          `#include <colorspace_fragment>
          gl_FragColor.rgb = loadingColor(gl_FragColor.rgb, vViewPosition.xy);`,
        );
    };

    target.needsUpdate = true;
  }

  function reset() {
    if (!material) return;
    preview.set(0, 0);
    material = undefined;
  }

  return { apply, reset };
}

// Each model is a single opaque mesh. Keep their normal depth
// and alpha testing, including cutouts in the solar cells. Writing depth first
// prevents translucent surfaces from accumulating at every overlapping part.
export function drawFaded(
  renderer: T.WebGLRenderer,
  scene: T.Scene,
  camera: T.Camera,
  root: T.Object3D,
  opacity: number,
) {
  const mesh = root.getObjectByProperty("isMesh", true);
  if (!(mesh instanceof T.Mesh)) return;

  const material: T.Material = mesh.material;
  const { blending, blendSrc, blendDst, blendAlpha, colorWrite } = material;
  renderer.clearDepth();
  material.blending = T.CustomBlending;
  material.blendSrc = T.ConstantAlphaFactor;
  material.blendDst = T.OneMinusConstantAlphaFactor;
  material.blendAlpha = opacity;

  try {
    if (opacity > 0) {
      material.colorWrite = false;
      renderer.render(scene, camera);
    }

    material.colorWrite = true;
    renderer.render(scene, camera);
  } finally {
    material.colorWrite = colorWrite;
    material.blending = blending;
    material.blendSrc = blendSrc;
    material.blendDst = blendDst;
    material.blendAlpha = blendAlpha;
  }
}

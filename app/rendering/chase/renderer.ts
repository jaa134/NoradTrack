import * as T from "three";
import type { SpacecraftPose } from "../camera";
import type { Model, ModelQuality } from "./catalog";
import { createPreviewTint, drawFaded } from "./fade";
import { createChaseLighting, type EarthUniforms } from "./lighting";
import { createChaseModel } from "./model";
import type { RevealFrame } from "./reveal";

// At a 55° field of view, a model spanning 12 units fills half the view.
const fieldOfView = 55;
const cameraDistance = 12 / Math.tan(T.MathUtils.degToRad(fieldOfView / 2));

interface ChaseView {
  kind: Model;
  quality: ModelQuality | undefined;
  zoom: number;
  entering: boolean;
  reduced: boolean;
}

// Render in spacecraft units, independently of the planet's depth buffer.
// This preserves small details and shadow precision even at high altitudes.
export function createChaseRenderer(earth: EarthUniforms, request: () => void) {
  const scene = new T.Scene();
  const camera = new T.PerspectiveCamera(fieldOfView, 1, 0.1, 500);
  const lighting = createChaseLighting(scene, earth);
  const model = createChaseModel(scene, { prepare: lighting.prepare, request });
  const tint = createPreviewTint();

  function alignCamera(view: T.PerspectiveCamera, zoom: number) {
    if (camera.aspect !== view.aspect || camera.zoom !== zoom) {
      camera.aspect = view.aspect;
      camera.zoom = zoom;
      camera.updateProjectionMatrix();
    }

    const distance = cameraDistance / Math.min(1, view.aspect * 1.06);
    camera.quaternion.copy(view.quaternion);
    camera.position.set(0, 0, distance).applyQuaternion(view.quaternion);
  }

  function drawPreview(renderer: T.WebGLRenderer, frame: RevealFrame) {
    const { preview, detail } = model;
    if (!preview) return;

    // If a download fails, fade the same mesh back to its normal colors.
    const recovery = detail ? 0 : frame.solid;
    const opacity = frame.preview + recovery;
    if (opacity <= 0) return;

    tint.apply(preview.material, 1 - recovery, frame.wave);
    lighting.setShadows(false);
    renderer.shadowMap.enabled = false;
    if (detail) detail.visible = false;

    try {
      drawFaded(renderer, scene, camera, preview, opacity);
    } finally {
      if (detail) detail.visible = true;
      preview.visible = !detail;
    }
  }

  function render(
    renderer: T.WebGLRenderer,
    view: T.PerspectiveCamera,
    pose: SpacecraftPose | undefined,
    { kind, quality, zoom, entering, reduced }: ChaseView,
  ) {
    const loadedQuality = model.update(pose, kind, quality, entering);

    if (!pose) {
      lighting.releaseShadow();
      return;
    }

    alignCamera(view, zoom);
    lighting.update(pose, loadedQuality);

    const fade = model.transition(performance.now(), reduced);
    if (fade?.animate) request();

    const { autoClear, shadowMap } = renderer;
    const shadows = shadowMap.enabled;

    try {
      renderer.autoClear = false;

      if (fade) {
        drawPreview(renderer, fade);
        if (!model.detail) return;
      } else tint.reset();

      lighting.setShadows(!!loadedQuality);
      shadowMap.enabled = !!loadedQuality;

      if (fade && model.detail) {
        drawFaded(renderer, scene, camera, model.detail, fade.solid);
      } else {
        renderer.clearDepth();
        renderer.render(scene, camera);
      }
    } finally {
      renderer.autoClear = autoClear;
      shadowMap.enabled = shadows;
    }
  }

  function dispose() {
    model.dispose();
    lighting.releaseShadow();
    scene.clear();
  }

  return { render, dispose };
}

import type * as T from "three";
import type { SpacecraftPose } from "../camera";
import { disposeSpacecraft, loadSpacecraft } from "./assets";
import { modelURL, type Model, type ModelQuality } from "./catalog";
import { createSpacecraftPreview } from "./previews";
import { createChaseReveal } from "./reveal";

interface ModelOptions {
  prepare: (root: T.Group) => void;
  request: () => void;
  load?: typeof loadSpacecraft;
  now?: () => number;
}

interface LoadedModel {
  root: T.Group;
  quality: ModelQuality;
}

function orient(root: T.Object3D, pose: SpacecraftPose) {
  root.visible = true;
  root.quaternion.copy(pose.orientation);
  root.rotateZ(-0.055);
}

// Own one selected design. The lightweight preview and the downloaded mesh
// can coexist during the dissolve, but only one download can replace them.
export function createChaseModel(
  scene: T.Scene,
  { prepare, request, load = loadSpacecraft, now = () => performance.now() }: ModelOptions,
) {
  const reveal = createChaseReveal();
  let selected: Model | undefined;
  let preview: ReturnType<typeof createSpacecraftPreview> | undefined;
  let detail: LoadedModel | undefined;
  let pending: AbortController | undefined;
  let attempted: ModelQuality | undefined;

  function releasePreview() {
    if (preview) disposeSpacecraft(preview);
    preview = undefined;
  }

  function cancelDownload() {
    pending?.abort();
    pending = undefined;
    attempted = undefined;
  }

  function dispose() {
    cancelDownload();
    reveal.reset();
    releasePreview();
    if (detail) disposeSpacecraft(detail.root);
    detail = undefined;
    selected = undefined;
  }

  async function download(model: Model, quality: ModelQuality) {
    const controller = new AbortController();
    pending = controller;
    attempted = quality;
    if (!detail && !preview) reveal.begin(now());

    let root: T.Group | undefined;

    try {
      root = await load(modelURL(model, quality), controller.signal);
      if (controller.signal.aborted) return;

      prepare(root);
      if (detail) disposeSpacecraft(detail.root);
      detail = { root, quality };
      scene.add(root);
    } catch {
      // Keep the visible mesh. Remember the failed tier to avoid retrying every frame.
    } finally {
      // Decoding can finish after cancellation. Discard stale results without
      // waking a paused view or interrupting the new selection's transition.
      if (root && root !== detail?.root) disposeSpacecraft(root);

      if (pending === controller) {
        pending = undefined;
        request();
      }
    }
  }

  function select(model: Model, quality: ModelQuality | undefined, active: boolean) {
    if (selected !== model) {
      dispose();
      selected = model;
    }

    if (attempted && attempted !== quality) cancelDownload();

    if (!quality) {
      // Light mode can reuse the preview even during a pending download.
      if (detail) disposeSpacecraft(detail.root);
      detail = undefined;
      reveal.reset();
      return;
    }

    if (active && quality !== attempted && quality !== detail?.quality) void download(model, quality);
  }

  function update(pose: SpacecraftPose | undefined, model: Model, quality?: ModelQuality, entering = false) {
    const active = !!pose || entering;
    if (!active && !preview && !detail && !pending) return;

    // Use the camera move to fetch the asset before the first visible frame.
    select(model, quality, active);

    if (!pose) {
      if (!entering && !pending) reveal.reset();

      if (detail) {
        detail.root.visible = false;
        releasePreview();
      }

      if (preview) preview.visible = false;
      return;
    }

    if (!preview && !detail && (!pending || reveal.previewDue(now()))) {
      preview = createSpacecraftPreview(model);
      scene.add(preview);
    }

    if (preview) orient(preview, pose);
    if (detail) orient(detail.root, pose);
    return detail?.quality;
  }

  function transition(time: number, reducedMotion: boolean) {
    const frame = reveal.sample(time, !!pending && !detail, reducedMotion);
    if (preview && detail && !frame?.preview) releasePreview();
    return frame;
  }

  return {
    update,
    transition,
    dispose,
    get preview() {
      return preview;
    },
    get detail() {
      return detail?.root;
    },
  };
}

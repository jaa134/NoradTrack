import * as T from "three";
import type { useTracker } from "../stores/tracker";

const recoveryMs = 3500;
const restoring = "Restoring 3D view…";

export function observeContext(canvas: HTMLCanvasElement, s: ReturnType<typeof useTracker>) {
  let lost = false,
    disposed = false,
    recoverTimer = 0;

  function onLost(event: Event) {
    event.preventDefault();
    lost = true;
    s.notice = restoring;
    clearTimeout(recoverTimer);
    recoverTimer = window.setTimeout(recover, recoveryMs);
  }

  function recover() {
    if (disposed || !lost) return;
    lost = false;
    clearTimeout(recoverTimer);
    if (s.notice === restoring) s.notice = "";
    s.renderVersion++;
  }

  canvas.addEventListener("webglcontextlost", onLost);
  canvas.addEventListener("webglcontextrestored", recover);
  return {
    get lost() {
      return lost;
    },
    dispose() {
      disposed = true;
      clearTimeout(recoverTimer);
      canvas.removeEventListener("webglcontextlost", onLost);
      canvas.removeEventListener("webglcontextrestored", recover);
      if (s.notice === restoring) s.notice = "";
    },
  };
}

export function disposeScene(scene: T.Scene, renderer: T.WebGLRenderer | null) {
  scene.traverse((obj) => {
    if (obj instanceof T.Mesh || obj instanceof T.Points || obj instanceof T.Line) {
      obj.geometry.dispose();
      for (const material of [obj.material].flat()) material.dispose();
    }
  });

  scene.clear();
  renderer?.dispose();
  renderer?.forceContextLoss();
}

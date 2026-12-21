import * as T from "three";
import type { Ref } from "vue";
import type { Lens } from "./camera";
import { drift } from "./orbitLayers";
import type { useTracker } from "../stores/tracker";

export function bindSceneInput(
  canvas: HTMLCanvasElement,
  s: ReturnType<typeof useTracker>,
  aim: Ref<{ yaw: number; pitch: number }>,
  setLens: (l: Lens) => void,
  ride: () => boolean,
  project: (point: T.Vector3) => T.Vector3 | null,
) {
  let pointer: { x: number; y: number; yaw: number; pitch: number } | null = null;
  let pressed: PointerEvent | undefined;

  canvas.onpointerdown = (e) => {
    pressed = e.isPrimary ? e : undefined;

    if (ride() && e.isPrimary) {
      canvas.setPointerCapture(e.pointerId);
      pointer = { x: e.clientX, y: e.clientY, ...aim.value };
    }
  };

  canvas.onpointermove = (e) => {
    if (!pointer || !e.isPrimary || !ride()) return;
    if (s.lens === "Chase") s.lens = "Ahead";

    aim.value = {
      yaw: pointer.yaw - (120 * (e.clientX - pointer.x)) / canvas.clientWidth,
      pitch: T.MathUtils.clamp(pointer.pitch + (85 * (e.clientY - pointer.y)) / canvas.clientHeight, -70, 85),
    };
  };

  canvas.onpointercancel = () => {
    pointer = null;
    pressed = undefined;
  };

  canvas.onkeydown = (e) => {
    if (!ride()) return;

    if (e.key === "Home") {
      setLens(s.lens);
      return;
    }

    const dx = Number(e.key === "ArrowRight") - Number(e.key === "ArrowLeft");
    const dy = Number(e.key === "ArrowUp") - Number(e.key === "ArrowDown");

    if (dx || dy) {
      e.preventDefault();
      if (s.lens === "Chase") s.lens = "Ahead";
      aim.value = { yaw: aim.value.yaw + dx * 8, pitch: T.MathUtils.clamp(aim.value.pitch + dy * 6, -70, 85) };
    }
  };

  canvas.onpointerup = (e) => {
    pointer = null;
    if (
      ride() ||
      s.moonFocus ||
      s.polarFocus ||
      s.cinematic ||
      !pressed ||
      Math.hypot(e.clientX - pressed.clientX, e.clientY - pressed.clientY) > 5 ||
      !s.data ||
      s.data.slots
    )
      return;
    pressed = undefined;
    const box = canvas.getBoundingClientRect(),
      width = box.width,
      height = box.height;
    const a = new T.Vector3(),
      v = new T.Vector3();
    const elapsed = drift(s);

    // A touch on the highlighted ring keeps its target even in dense swarms.
    if (s.detail) {
      const p = project(a.fromArray(s.detail.p));

      if (
        p &&
        Math.hypot(e.clientX - box.left - ((p.x + 1) * width) / 2, e.clientY - box.top - ((1 - p.y) * height) / 2) <
          (e.pointerType === "touch" ? 22 : 12)
      ) {
        s.panel = "Details";
        return;
      }
    }

    let closest = e.pointerType === "touch" ? 18 : 9,
      id = 0;

    for (const i of s.mask) {
      a.fromArray(s.data.points, 3 * i);
      if (s.data.velocity) a.addScaledVector(v.fromArray(s.data.velocity, 3 * i), elapsed);
      if (a.lengthSq() < 0.98) continue;
      const tmp = project(a);
      if (!tmp) continue;
      const dist = Math.hypot(
        e.clientX - box.left - ((tmp.x + 1) * width) / 2,
        e.clientY - box.top - ((1 - tmp.y) * height) / 2,
      );

      if (dist < closest) {
        id = s.catalogue[i]!.id;
        closest = dist;
      }
    }

    if (id) {
      s.select(id);
      s.panel = "Details";
    } else s.panel = null;
  };

  return () => {
    canvas.onpointerdown = canvas.onpointermove = canvas.onpointercancel = canvas.onpointerup = canvas.onkeydown = null;
  };
}

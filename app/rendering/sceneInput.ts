import * as T from "three";
import type { Ref } from "vue";
import type { Place } from "../lib/orbit";
import { flightTilt, type Lens } from "./camera";
import { bindChaseZoom } from "./chase/zoom";
import { drift } from "./orbitLayers";
import type { useTracker } from "../stores/tracker";

const picker = new T.Raycaster();
const surface = new T.Sphere(new T.Vector3(), 1);
const pointerPosition = new T.Vector2();
const intersection = new T.Vector3();

export function surfaceAt(camera: T.PerspectiveCamera, x: number, y: number): Place | null {
  picker.setFromCamera(pointerPosition.set(x, y), camera);
  const hit = picker.ray.intersectSphere(surface, intersection);
  if (!hit) return null;

  return {
    lat: T.MathUtils.radToDeg(Math.asin(T.MathUtils.clamp(hit.y, -1, 1))),
    lon: T.MathUtils.radToDeg(Math.atan2(-hit.z, hit.x)),
  };
}

interface SceneControls {
  aim: Ref<{ yaw: number; pitch: number }>;
  zoom: Ref<number>;
  recenter: () => void;
  ride: () => boolean;
  project: (point: T.Vector3) => T.Vector3 | null;
  pickSurface: (x: number, y: number) => void;
  canPick: () => boolean;
}

interface Gesture {
  id: number;
  x: number;
  y: number;
  yaw: number;
  pitch: number;
  lens: Lens | null;
  dragged: boolean;
}

const tapRadius = 5;

export function bindSceneInput(
  canvas: HTMLCanvasElement,
  s: ReturnType<typeof useTracker>,
  { aim, zoom, recenter, ride, project, pickSurface, canPick }: SceneControls,
) {
  let gesture: Gesture | null = null;
  const chaseZoom = bindChaseZoom(canvas, zoom, () => ride() && s.lens === "Chase");

  function pointCamera(yaw: number, pitch: number) {
    if (s.lens !== "Chase") {
      aim.value = { yaw, pitch: T.MathUtils.clamp(pitch, -70, 85) };
      return;
    }

    // Aim is relative to the default view. Stop at the two poles so reversing
    // a drag responds immediately, even after circling the spacecraft.
    const radius = s.detail ? Math.hypot(...s.detail.p) : 1;
    const tilt = T.MathUtils.radToDeg(flightTilt(radius));

    aim.value = {
      yaw: T.MathUtils.euclideanModulo(yaw + 180, 360) - 180,
      pitch: T.MathUtils.clamp(pitch, tilt - 90, tilt + 90),
    };
  }

  canvas.onpointerdown = (e) => {
    chaseZoom.start(e);

    // A second finger turns a tap into a multi-touch gesture.
    if (!e.isPrimary || e.button !== 0) {
      gesture = null;
      return;
    }

    const lens = ride() ? s.lens : null;
    if (lens) canvas.setPointerCapture(e.pointerId);

    gesture = { id: e.pointerId, x: e.clientX, y: e.clientY, ...aim.value, lens, dragged: false };
  };

  canvas.onpointermove = (e) => {
    chaseZoom.move(e);
    if (!gesture || e.pointerId !== gesture.id) return;

    const dx = e.clientX - gesture.x;
    const dy = e.clientY - gesture.y;
    if (!gesture.dragged && Math.hypot(dx, dy) <= tapRadius) return;

    gesture.dragged = true;
    if (!ride() || gesture.lens !== s.lens) return;

    const yaw = dx / canvas.clientWidth;
    const pitch = dy / canvas.clientHeight;

    if (s.lens === "Chase") {
      pointCamera(gesture.yaw + 220 * yaw, gesture.pitch - 150 * pitch);
      // Continue from the clamped angle so reversing at a pole is immediate.
      gesture.x = e.clientX;
      gesture.y = e.clientY;
      gesture.yaw = aim.value.yaw;
      gesture.pitch = aim.value.pitch;
    } else {
      pointCamera(gesture.yaw - 120 * yaw, gesture.pitch + 85 * pitch);
    }
  };

  function cancelGesture(e: PointerEvent) {
    chaseZoom.end(e);
    if (gesture?.id === e.pointerId) gesture = null;
  }

  canvas.onpointercancel = cancelGesture;
  canvas.onlostpointercapture = cancelGesture;

  canvas.onkeydown = (e) => {
    if (!ride() || chaseZoom.key(e)) return;

    if (e.key === "Home") {
      e.preventDefault();
      recenter();
      return;
    }

    const dx = Number(e.key === "ArrowRight") - Number(e.key === "ArrowLeft");
    const dy = Number(e.key === "ArrowUp") - Number(e.key === "ArrowDown");

    if (dx || dy) {
      e.preventDefault();
      pointCamera(aim.value.yaw + dx * 8, aim.value.pitch + dy * 6);
    }
  };

  canvas.onpointerup = (e) => {
    chaseZoom.end(e);
    if (!gesture || gesture.id !== e.pointerId) return;

    const start = gesture;
    gesture = null;

    if (
      start.dragged ||
      start.lens !== (ride() ? s.lens : null) ||
      !canPick() ||
      s.moonFocus ||
      s.polarFocus ||
      s.cinematic ||
      Math.hypot(e.clientX - start.x, e.clientY - start.y) > tapRadius
    )
      return;

    const box = canvas.getBoundingClientRect(),
      width = box.width,
      height = box.height;

    if (ride()) {
      pickSurface(((e.clientX - box.left) / width) * 2 - 1, 1 - ((e.clientY - box.top) / height) * 2);
      return;
    }

    // Ride only propagates a subset of objects. Globe picking needs the full catalog.
    if (!s.data || s.data.slots) return;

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
    chaseZoom.dispose();
    canvas.onpointerdown = canvas.onpointermove = canvas.onpointerup = null;
    canvas.onpointercancel = canvas.onlostpointercapture = null;
    canvas.onkeydown = null;
  };
}

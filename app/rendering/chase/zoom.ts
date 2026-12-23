import { MathUtils, Vector2 } from "three";
import type { Ref } from "vue";

const minZoom = 0.65;
const maxZoom = 3.5;
const keyStep = 1.2;
const lineHeight = 16;

export function bindChaseZoom(canvas: HTMLCanvasElement, zoom: Ref<number>, enabled: () => boolean) {
  const touches = new Map<number, Vector2>();

  function magnify(factor: number) {
    zoom.value = MathUtils.clamp(zoom.value * factor, minZoom, maxZoom);
  }

  function wheel(event: WheelEvent) {
    if (!enabled()) return;
    event.preventDefault();

    // Wheel deltas can be reported in pixels, lines or pages. Trackpad
    // pinches arrive as much smaller wheel events with Ctrl pressed.
    const unit = event.deltaMode === 1 ? lineHeight : event.deltaMode === 2 ? canvas.clientHeight : 1;
    const sensitivity = event.ctrlKey ? 0.009 : 0.002;
    magnify(Math.exp(-event.deltaY * unit * sensitivity));
  }

  function key(event: KeyboardEvent) {
    if (!enabled() || event.ctrlKey || event.metaKey) return false;
    if (!["+", "=", "-"].includes(event.key)) return false;

    event.preventDefault();
    magnify(event.key === "-" ? 1 / keyStep : keyStep);
    return true;
  }

  function start(event: PointerEvent) {
    if (event.pointerType !== "touch" || !enabled()) return;
    if (event.isPrimary) touches.clear();
    touches.set(event.pointerId, new Vector2(event.clientX, event.clientY));
    if (!event.isPrimary) canvas.setPointerCapture(event.pointerId);
  }

  function move(event: PointerEvent) {
    const point = touches.get(event.pointerId);
    if (!point) return;

    if (!enabled()) {
      touches.clear();
      return;
    }

    if (touches.size !== 2) {
      point.set(event.clientX, event.clientY);
      return;
    }

    const [first, second] = touches.values();
    if (!first || !second) return;

    const before = first.distanceTo(second);
    point.set(event.clientX, event.clientY);

    if (before > 1) magnify(first.distanceTo(second) / before);
  }

  function end(event: PointerEvent) {
    touches.delete(event.pointerId);
  }

  function dispose() {
    touches.clear();
    canvas.removeEventListener("wheel", wheel);
  }

  canvas.addEventListener("wheel", wheel, { passive: false });
  return { start, move, end, key, dispose };
}

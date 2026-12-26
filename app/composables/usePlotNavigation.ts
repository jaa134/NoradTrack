import { ref } from "vue";
import { fullPlot, movePlot, projectPlot, type PlotFrame, type PlotView, type Point } from "../lib/plotViewport";

const tapTolerance = 6;
const panStep = 36;

type Gesture = { center: Point; distance: number };

function measureGesture(first: Point, second?: Point): Gesture {
  if (!second) return { center: first, distance: 1 };

  const center = { x: (first.x + second.x) / 2, y: (first.y + second.y) / 2 };
  const distance = Math.hypot(second.x - first.x, second.y - first.y);
  return { center, distance: Math.max(1, distance) };
}

export function usePlotNavigation(request: () => void, selected: () => Point | undefined) {
  const zoom = ref(1);
  const pointers = new Map<number, Point>();
  let frame: PlotFrame;
  let view = fullPlot;
  let start: Gesture & { view: PlotView };
  let bounds: DOMRect;
  let moved = false;
  let touchMode: "idle" | "single" | "pinch" = "idle";

  function project(fit: PlotFrame) {
    frame = fit;
    return projectPlot(frame, view);
  }

  function update(next: PlotView) {
    if (view === next) return;
    view = next;
    zoom.value = view.zoom;
    request();
  }

  function reset() {
    pointers.clear();
    touchMode = "idle";
    update(fullPlot);
  }

  function step(direction: number) {
    // Keyboard zoom starts at the selected satellite. Gestures use the pointer position.
    const focus = view.zoom === 1 && direction > 0 ? selected() : undefined;
    if (focus) update({ ...focus, zoom: 2 });
    else update(movePlot(view, frame, frame, frame, 2 ** direction));
  }

  function position(contact: PointerEvent | Touch): Point {
    return { x: contact.clientX - bounds.left, y: contact.clientY - bounds.top };
  }

  function move({ center, distance }: Gesture) {
    if (!moved && Math.hypot(center.x - start.center.x, center.y - start.center.y) < tapTolerance) return;
    moved = true;
    update(movePlot(start.view, frame, start.center, center, distance / start.distance));
  }

  // Safari also sends gesture events for desktop trackpads. Only claim
  // gestures that started with fingers on this canvas.
  function preventPageZoom(event: Event) {
    if (touchMode !== "idle" && event.cancelable) event.preventDefault();
  }

  // Safari can cancel pointers mid-pinch. Follow the canvas's touches from
  // the second finger landing until the last one lifts.
  function handleTouches(event: TouchEvent) {
    if (!frame) return;
    const first = event.targetTouches[0];
    const second = event.targetTouches[1];

    if (!first) {
      touchMode = "idle";
      return;
    }

    if (touchMode !== "pinch") {
      if (event.type !== "touchstart") return;

      if (!second) {
        touchMode = "single";
        return;
      }

      pointers.clear();
      touchMode = "pinch";
      moved = true;
      bounds = (event.currentTarget as HTMLCanvasElement).getBoundingClientRect();
    }

    if (second) preventPageZoom(event);

    const current = measureGesture(position(first), second && position(second));
    if (event.type === "touchmove") move(current);
    else start = { ...current, view };
  }

  function pointerGesture() {
    const [first, second] = pointers.values();
    return measureGesture(first!, second);
  }

  function pointerDown(event: PointerEvent) {
    if (!frame || touchMode === "pinch" || event.button !== 0 || pointers.size >= 2) return;
    const canvas = event.currentTarget as HTMLCanvasElement;
    canvas.setPointerCapture(event.pointerId);

    if (!pointers.size) bounds = canvas.getBoundingClientRect();
    moved = pointers.size > 0;
    pointers.set(event.pointerId, position(event));
    start = { ...pointerGesture(), view };
  }

  function pointerMove(event: PointerEvent) {
    if (!pointers.has(event.pointerId)) return;
    pointers.set(event.pointerId, position(event));
    move(pointerGesture());
  }

  function pointerEnd(event: PointerEvent) {
    if (!pointers.delete(event.pointerId)) return;
    if (event.type !== "pointerup") moved = true;
    // Continue with one finger from the current position after a pinch.
    if (pointers.size) start = { ...pointerGesture(), view };
  }

  function wheel(event: WheelEvent) {
    if (!frame || !event.deltaY) return;
    event.preventDefault();
    const canvas = event.currentTarget as HTMLCanvasElement;
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? canvas.clientHeight : 1;
    const factor = Math.exp(-event.deltaY * unit * (event.ctrlKey ? 0.009 : 0.002));
    const anchor = { x: event.offsetX, y: event.offsetY };
    update(movePlot(view, frame, anchor, anchor, factor));
  }

  function key(event: KeyboardEvent) {
    if (!frame || event.ctrlKey || event.metaKey || event.altKey) return;
    const dx = Number(event.key === "ArrowLeft") - Number(event.key === "ArrowRight");
    const dy = Number(event.key === "ArrowUp") - Number(event.key === "ArrowDown");

    if (event.key === "Home" || event.key === "0") reset();
    else if (["+", "=", "-"].includes(event.key)) step(event.key === "-" ? -1 : 1);
    else if (view.zoom > 1 && (dx || dy)) {
      const destination = { x: frame.x + dx * panStep, y: frame.y + dy * panStep };
      update(movePlot(view, frame, frame, destination, 1));
    } else return;

    event.preventDefault();
  }

  const events = {
    keydown: key,
    gesturestart: preventPageZoom,
    gesturechange: preventPageZoom,
    touchstart: handleTouches,
    touchmove: handleTouches,
    touchend: handleTouches,
    touchcancel: handleTouches,
    pointerdown: pointerDown,
    pointermove: pointerMove,
    pointerup: pointerEnd,
    pointercancel: pointerEnd,
    lostpointercapture: pointerEnd,
    wheel,
  };
  return { events, project, zoom, reset, wasTap: () => !moved };
}

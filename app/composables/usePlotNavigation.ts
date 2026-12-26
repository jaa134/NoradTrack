import { ref } from "vue";
import { fullPlot, movePlot, projectPlot, type PlotFrame, type PlotView, type Point } from "../lib/plotViewport";

const tapTolerance = 6;
const panStep = 36;

function gesture(points: Map<number, Point>) {
  const [a, b] = [...points.values()];
  if (!a || !b) return { center: a!, distance: 1 };

  const center = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  return { center, distance: Math.max(1, Math.hypot(b.x - a.x, b.y - a.y)) };
}

export function usePlotNavigation(request: () => void, selected: () => Point | undefined) {
  const zoom = ref(1);
  const pointers = new Map<number, Point>();
  let frame: PlotFrame;
  let view = fullPlot;
  let start: ReturnType<typeof gesture> & { view: PlotView };
  let bounds: DOMRect;
  let moved = false;

  function project(fit: PlotFrame) {
    frame = fit;
    return projectPlot(frame, view);
  }

  function update(next: PlotView) {
    view = next;
    zoom.value = view.zoom;
    request();
  }

  function reset() {
    pointers.clear();
    update(fullPlot);
  }

  function step(direction: number) {
    // Keyboard zoom starts at the selected satellite. Gestures use the pointer position.
    const focus = view.zoom === 1 && direction > 0 ? selected() : undefined;
    if (focus) update({ ...focus, zoom: 2 });
    else update(movePlot(view, frame, frame, frame, 2 ** direction));
  }

  function down(event: PointerEvent) {
    if (!frame || event.button !== 0 || pointers.size >= 2) return;
    const canvas = event.currentTarget as HTMLCanvasElement;
    canvas.setPointerCapture(event.pointerId);

    if (!pointers.size) bounds = canvas.getBoundingClientRect();
    moved = pointers.size > 0;
    pointers.set(event.pointerId, { x: event.clientX - bounds.left, y: event.clientY - bounds.top });
    start = { ...gesture(pointers), view };
  }

  function move(event: PointerEvent) {
    if (!pointers.has(event.pointerId)) return;
    const x = event.clientX - bounds.left;
    const y = event.clientY - bounds.top;
    if (!moved && Math.hypot(x - start.center.x, y - start.center.y) < tapTolerance) return;

    moved = true;
    pointers.set(event.pointerId, { x, y });
    if (pointers.size === 1 && view.zoom === 1) return;
    const { center, distance } = gesture(pointers);
    update(movePlot(start.view, frame, start.center, center, distance / start.distance));
  }

  function end(event: PointerEvent) {
    if (!pointers.delete(event.pointerId)) return;
    if (event.type !== "pointerup") moved = true;
    // Continue with one finger from the current position after a pinch.
    if (pointers.size) start = { ...gesture(pointers), view };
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
    pointerdown: down,
    pointermove: move,
    pointerup: end,
    pointercancel: end,
    lostpointercapture: end,
    wheel,
  };
  return { events, project, zoom, reset, wasTap: () => !moved };
}

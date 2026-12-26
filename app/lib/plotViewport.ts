// The focus is measured in horizon radii, so resizing keeps the same patch of sky in view.
export type Point = { x: number; y: number };
export type PlotFrame = Point & { radius: number };
export type PlotView = Point & { zoom: number };

export const fullPlot: PlotView = { x: 0, y: 0, zoom: 1 };
const maxPlotZoom = 8;
export const labelMargin = 21;

// Fit the horizon and compass labels between the controls at 1×. The drawing
// surface stays full-screen, so panning and zooming can use every pixel.
export function fitPlot(width: number, top: number, bottom: number, availableWidth = width): PlotFrame {
  const radius = Math.min(availableWidth, bottom - top) / 2 - labelMargin;
  return { x: width / 2, y: (top + bottom) / 2, radius: Math.max(10, radius) };
}

export function projectPlot(frame: PlotFrame, view: PlotView): PlotFrame {
  const radius = frame.radius * view.zoom;
  return { x: frame.x - view.x * radius, y: frame.y - view.y * radius, radius };
}

// Keep the point beneath the fingers stationary as their midpoint and distance change.
export function movePlot(view: PlotView, frame: PlotFrame, from: Point, to: Point, factor: number): PlotView {
  const zoom = Math.min(maxPlotZoom, Math.max(1, view.zoom * factor));
  if (zoom === 1) return fullPlot;

  const x = view.x + ((from.x - frame.x) / view.zoom - (to.x - frame.x) / zoom) / frame.radius;
  const y = view.y + ((from.y - frame.y) / view.zoom - (to.y - frame.y) / zoom) / frame.radius;

  // Allow any point on the horizon to reach the center, but never lose the entire plot.
  const distance = Math.hypot(x, y);
  const limit = Math.min(1, zoom - 1);
  const scale = distance > limit ? limit / distance : 1;
  return { zoom, x: x * scale, y: y * scale };
}

import { vi } from "vitest";

// Record the drawing calls that the plot and overlay tests inspect.
export function canvasContext() {
  const gradient = () => ({ addColorStop: vi.fn() });
  const ctx = {
    createLinearGradient: gradient,
    createRadialGradient: gradient,
    save: vi.fn(),
    restore: vi.fn(),
    setTransform: vi.fn(),
    translate: vi.fn(),
    clearRect: vi.fn(),
    beginPath: vi.fn(),
    closePath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    arc: vi.fn(),
    setLineDash: vi.fn(),
    stroke: vi.fn(),
    fill: vi.fn(),
    fillRect: vi.fn(),
    fillText: vi.fn(),
    strokeText: vi.fn(),
  };
  return ctx as typeof ctx & CanvasRenderingContext2D;
}

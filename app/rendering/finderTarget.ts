import type { Surface } from "../composables/useCanvas";
import type { viewProjection } from "../lib/pointing";
import type { XY } from "../lib/sky";

type Projection = ReturnType<typeof viewProjection>;
type ProjectedPoint = ReturnType<Projection["locate"]>;
type Viewport = Pick<Surface, "w" | "h">;

const targetColor = "#77ffda";
const sideInset = 38;
const panelClearance = 24;
const minVerticalReach = 34;

const markerRadius = 11;
const dotRadius = 4;
const markerLabelOffset = 28;
const arrowLabelOffset = 36;
const tiltLabelOffset = 34;

// Reserve space for the target before the sky renderer places its labels.
export function layoutFinderTarget({ w, h }: Viewport, point: ProjectedPoint, panelTop: number) {
  const centerX = w / 2;
  const centerY = h / 2;
  const halfWidth = centerX - sideInset;
  const halfHeight = Math.max(minVerticalReach, panelTop - centerY - panelClearance);
  const { x, y, z } = point;

  if (z > 0 && Math.abs(x - centerX) < halfWidth && Math.abs(y - centerY) < halfHeight) {
    const labelY = y - markerLabelOffset;
    const reserved: XY[] = [
      [x, y],
      [x, labelY],
    ];

    return { kind: "marker" as const, x, y, labelY, reserved };
  }

  // Stop at the first edge reached along the arrow's direction.
  const dx = Math.cos(point.arrow);
  const dy = Math.sin(point.arrow);
  const reach = Math.min(halfWidth / Math.abs(dx), halfHeight / Math.abs(dy));
  const arrowX = centerX + dx * reach;
  const arrowY = centerY + dy * reach;

  return {
    kind: "arrow" as const,
    x: arrowX,
    y: arrowY,
    angle: point.arrow,
    distance: point.distance,
    labelX: arrowX - dx * arrowLabelOffset,
    labelY: arrowY - dy * arrowLabelOffset,
  };
}

export function drawFinderRing(ctx: CanvasRenderingContext2D, x: number, y: number, radius: number, color: string) {
  ctx.strokeStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.stroke();
}

export function drawFinderTarget(
  ctx: CanvasRenderingContext2D,
  layout: ReturnType<typeof layoutFinderTarget>,
  name: string,
) {
  const { x, y, labelY } = layout;
  ctx.fillStyle = targetColor;
  ctx.lineWidth = 2;

  if (layout.kind === "marker") {
    drawFinderRing(ctx, x, y, markerRadius, targetColor);
    ctx.beginPath();
    ctx.arc(x, y, dotRadius, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillText(name, x, labelY);
    return;
  }

  const tip = 13;
  const tail = -10;
  const notch = -4;
  const halfWidth = 10;

  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(layout.angle);
  ctx.beginPath();
  ctx.moveTo(tip, 0);
  ctx.lineTo(tail, -halfWidth);
  ctx.lineTo(notch, 0);
  ctx.lineTo(tail, halfWidth);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  ctx.fillText(Math.round(layout.distance) + "°", layout.labelX, labelY);
}

// Without a north reference, only elevation can be compared to the target.
export function drawTiltGuide({ ctx, w, h }: Surface, elevationDifference: number) {
  const degrees = Math.round(elevationDifference);
  const label =
    Math.abs(degrees) <= 1 ? "At target elevation" : `Tilt ${degrees > 0 ? "up" : "down"} ${Math.abs(degrees)}°`;

  ctx.fillStyle = targetColor;
  ctx.fillText(label, w / 2, h / 2 - tiltLabelOffset);
}

import type { Surface } from "../composables/useCanvas";
import { rad, dot, normal, sunAt, type Place } from "../lib/orbit";
import { frameSky, overheadPoint } from "../lib/horizon";
import { fitPlot, labelMargin, type PlotFrame } from "../lib/plotViewport";
import { narrowWidth, shortHeight } from "./viewport";

const dirs = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];

type SkyViewport = {
  center: number;
  projectChart?: (fit: PlotFrame) => PlotFrame;
  controlsBottom: number;
  card?: Pick<HTMLElement, "offsetTop" | "offsetLeft" | "offsetWidth">;
  timelineTop?: number;
  explorer: Pick<HTMLElement, "offsetLeft" | "offsetWidth"> | null;
  place: Place | null;
  time: number;
};

// Paint the fixed horizon or overhead grid. The stars and pass must use this same projection.
export function skyBackdrop(
  { ctx, w, h }: Surface,
  { center, projectChart, controlsBottom, card, timelineTop, explorer, place, time }: SkyViewport,
) {
  const compact = h <= shortHeight;
  const stacked = compact ? w <= 490 : w <= narrowWidth;
  const header = stacked ? controlsBottom + 24 : compact ? 124 : 174;
  const top = controlsBottom ? Math.min(header, h * 0.43) : 36;

  // In a stacked layout the compass sits between the horizon and the card.
  // The card's offset includes the safe area, timeline height and any wrapped text.
  const compassOffset = 38;
  const lowerEdge = stacked && card?.offsetTop ? card.offsetTop : (timelineTop ?? h);
  const horizon = controlsBottom ? lowerEdge - 18 - compassOffset : h - 70;
  const base = Math.max(top + 44, horizon);
  const space = base - top;

  const scaleLabels: [number, number][] = [];

  const labels = (
    text: string,
    x: number,
    y: number,
    color = "#b6cada",
    size = 12,
    align: CanvasTextAlign = "center",
  ) => {
    ctx.font = "500 " + size + "px system-ui";
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
  };

  function circle(x: number, y: number, r: number, color: string) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
  }

  function stroke(color: string, width = 1) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.stroke();
  }

  const { span, x, y } = frameSky(w, h, center, top, base);

  function chartFrame() {
    const fit = fitPlot(w, controlsBottom, controlsBottom ? lowerEdge : h);
    if (!card || !controlsBottom || stacked) return fit;

    // Keep the rings centered unless the corner of the card would cover them.
    const right = card.offsetLeft + card.offsetWidth;
    const clearance = Math.hypot(Math.max(0, fit.x - right), Math.max(0, card.offsetTop - fit.y));
    if (clearance >= fit.radius + labelMargin) return fit;

    if (!compact) return fitPlot(w, controlsBottom, card.offsetTop);

    // On a landscape phone the available space is beside the card.
    const beside = fitPlot(w, controlsBottom, lowerEdge, w - right - card.offsetLeft);
    beside.x = Math.max(beside.x, right + beside.radius + labelMargin);
    return beside;
  }

  const chart = projectChart?.(chartFrame());

  const point = (az: number, el: number): [number, number] => {
    if (!chart) return [x(az), y(el)];
    const [a, b] = overheadPoint(az, el, chart.radius);
    return [chart.x + a, chart.y + b];
  };

  if (chart) {
    const { x: cx, y: cy, radius: r } = chart;
    const bg = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
    bg.addColorStop(0, "#060f1f");
    bg.addColorStop(0.8, "#0c2037");
    bg.addColorStop(1, "#244359");
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();

    for (const el of [0, 30, 60]) {
      ctx.beginPath();
      ctx.arc(cx, cy, r * (1 - el / 90), 0, Math.PI * 2);
      stroke(el ? "#ffffff2e" : "#7e9fba");
    }

    for (let i = 0; i < 8; i++) {
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(...point(i * 45, 0));
      stroke("#ffffff20");
      labels(dirs[i]!, ...point(i * 45, (-90 * 12) / r), i % 2 ? "#a8c1d2" : "#e4f7ff");
    }

    if (r > 88) {
      for (const el of [30, 60, 90]) {
        const row = cy - r * (1 - el / 90) - 9;
        labels(el + "°", cx + 14, row, "#a1b9cf", 11);
        scaleLabels.push([cx + 14, row]);
      }
    }
  } else {
    const elevation = place ? Math.asin(dot(normal(place), sunAt(time))) / rad : -12;
    const daylight = Math.max(0, Math.min(1, (elevation + 9) / 20));
    const dusk = Math.max(0, 1 - Math.abs(elevation + 5) / 12);
    const gradient = ctx.createLinearGradient(0, 0, 0, base + 6);
    gradient.addColorStop(0, "#030916");
    gradient.addColorStop(0.44, "rgb(10," + (23 + daylight * 42) + "," + (43 + daylight * 69) + ")");

    gradient.addColorStop(
      0.76,
      "rgb(" + (20 + daylight * 30) + "," + (47 + daylight * 69) + "," + (77 + daylight * 91) + ")",
    );

    gradient.addColorStop(
      0.92,
      "rgb(" +
        (44 + daylight * 63 + dusk * 103) +
        "," +
        (83 + daylight * 64 + dusk * 32) +
        "," +
        (117 + daylight * 65) +
        ")",
    );

    gradient.addColorStop(
      1,
      "rgb(" +
        (71 + daylight * 79 + dusk * 165) +
        "," +
        (115 + daylight * 61 + dusk * 43) +
        "," +
        (149 + daylight * 56 - dusk * 24) +
        ")",
    );

    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, w, h);
    // In landscape the card covers the left edge. Draw the elevation scale on the right.
    const rightScale = compact && !stacked && controlsBottom && card?.offsetTop;
    const sidebar = w > narrowWidth && !compact && explorer?.offsetWidth;
    const scaleX = rightScale
      ? w - card.offsetLeft - 76
      : sidebar
        ? explorer.offsetLeft + explorer.offsetWidth + 12
        : 13;

    for (const el of [15, 30, 45, 60, 75, 90]) {
      if (space < 245 && el % 30) continue;
      const row = y(el);
      ctx.beginPath();
      ctx.moveTo(rightScale ? 14 : scaleX + 31, row);
      ctx.lineTo(rightScale ? scaleX - 11 : w - 14, row);
      stroke("#d8ecff25");
      labels(el + "°", scaleX, row, "#c2daea", 11, "left");
      scaleLabels.push([scaleX + 10, row]);
    }

    // Periodic profiles keep the illustrative horizon continuous across north.
    for (let layer = 0; layer < 3; layer++) {
      ctx.beginPath();
      ctx.moveTo(-1, h);

      for (let px = -1; px < w + 3; px += 2) {
        const a = (center + (px / w - 0.5) * span) * rad + layer * 19;
        const hill =
          8 * Math.sin(7 * a) +
          4 * Math.cos(19 * a) +
          3 * Math.sin(42 * a) +
          1.4 * Math.sin(127 * a) +
          0.7 * Math.cos(431 * a);
        ctx.lineTo(px, base + layer * 9 - 4 + hill * Math.min(space / 300, 1.5));
      }

      ctx.lineTo(w + 1, h);
      ctx.closePath();
      ctx.fillStyle = ["#243852", "#13253a", "#071323"][layer]!;
      ctx.fill();
    }

    const dark = ctx.createLinearGradient(0, base, 0, h);
    dark.addColorStop(0, "rgba(3,10,19,0)");
    dark.addColorStop(0.92, "#030916");
    ctx.fillStyle = dark;
    ctx.fillRect(0, base, w, h - base);

    // In landscape, start the compass beside the card without shifting the bearings.
    const compassLeft = rightScale ? card.offsetLeft + card.offsetWidth : 0;

    for (let az = 0; az < 360; az += 5) {
      const px = x(az);
      if (px < compassLeft + 10 || px > w - 10) continue;
      const major = az % 45 === 0;
      ctx.fillStyle = major ? "#d6edff" : "#bcd3e180";
      ctx.fillRect(px, base + 16, 1, major ? 9 : 4);
      if (major) labels(dirs[az / 45]!, px, base + compassOffset, "#e6f4ff", 13);
      else if (az % 15 === 0 && w > 870) labels(az + "°", px, base + 37, "#91adc1", 11);
    }
  }

  return { point, labels, circle, stroke, scaleLabels };
}

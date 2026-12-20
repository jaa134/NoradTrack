import type { Surface } from "../composables/useCanvas";
import { rad, dot, normal, sunAt, type Place } from "../lib/orbit";
import { frameSky, overheadPoint } from "../lib/horizon";
import { narrowWidth, shortHeight } from "./viewport";

const dirs = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
type SkyViewport = {
  center: number;
  bearing: number;
  chart: boolean;
  preview: boolean;
  explorer: Pick<HTMLElement, "offsetLeft" | "offsetWidth"> | null;
  controlsVisible: boolean;
  place: Place | null;
  time: number;
};

// Paint the fixed horizon or overhead grid. The stars and pass must use this same projection.
export function skyBackdrop(
  { ctx, w, h }: Surface,
  { center, bearing, chart, preview, explorer, controlsVisible, place, time }: SkyViewport,
) {
  const compact = h <= shortHeight;
  const mobile = w <= narrowWidth && !compact;
  const shortPortrait = compact && w <= 490;
  const header = compact ? 124 : mobile ? (preview && h < 740 ? 180 : 210) : 174;
  const bottom = shortPortrait ? (preview ? 206 : 136) : compact ? 94 : mobile ? (preview ? 333 : 232) : 138;
  const floor = h - (controlsVisible ? bottom : 48);
  const top = controlsVisible ? Math.min(header, h * 0.43) : 36;
  // Follow the sidebar as it expands, collapses or disappears.
  const labelLeft =
    w > narrowWidth && !compact && explorer?.offsetWidth ? explorer.offsetLeft + explorer.offsetWidth + 12 : 13;
  const base = Math.max(top + 72, floor - 22);
  const space = base - top;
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
  const r = Math.min(w * 0.385, (space + 12) * 0.47);
  const middle = top + space / 2;
  const point = (az: number, el: number): [number, number] => {
    if (!chart) return [x(az), y(el)];
    const [a, b] = overheadPoint(az, el, bearing, r);
    return [w / 2 + a, middle + b];
  };
  if (chart) {
    const bg = ctx.createRadialGradient(w / 2, middle, 0, w / 2, middle, r);
    bg.addColorStop(0, "#060f1f");
    bg.addColorStop(0.8, "#0c2037");
    bg.addColorStop(1, "#244359");
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.arc(w / 2, middle, r, 0, Math.PI * 2);
    ctx.fill();
    for (const el of [0, 30, 60]) {
      ctx.beginPath();
      ctx.arc(w / 2, middle, r * (1 - el / 90), 0, Math.PI * 2);
      stroke(el ? "#ffffff2e" : "#7e9fba");
    }
    for (let i = 0; i < 8; i++) {
      ctx.beginPath();
      ctx.moveTo(w / 2, middle);
      ctx.lineTo(...point(i * 45, 0));
      stroke("#ffffff20");
      labels(dirs[i]!, ...point(i * 45, (-90 * 18) / r), i % 2 ? "#a8c1d2" : "#e4f7ff");
    }
    if (r > 88)
      for (const el of [30, 60, 90]) labels(el + "°", w / 2 + 14, middle - r * (1 - el / 90) - 9, "#a1b9cf", 11);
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
    for (const el of [15, 30, 45, 60, 75, 90]) {
      if (space < 245 && el % 30) continue;
      ctx.beginPath();
      ctx.moveTo(labelLeft + 31, y(el));
      ctx.lineTo(w - 14, y(el));
      stroke("#d8ecff25");
      labels(el + "°", labelLeft, y(el), "#c2daea", 11, "left");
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
    for (let az = 0; az < 360; az += 5) {
      const px = x(az);
      if (px < 10 || px > w - 10) continue;
      const major = az % 45 === 0;
      ctx.fillStyle = major ? "#d6edff" : "#bcd3e180";
      ctx.fillRect(px, base + 16, 1, major ? 9 : 4);
      if (major) labels(dirs[az / 45]!, px, base + 38, "#e6f4ff", 13);
      else if (az % 15 === 0 && w > 870) labels(az + "°", px, base + 37, "#91adc1", 11);
    }
  }

  return { point, labels, circle, stroke };
}

import { describe, expect, it } from "vitest";
import { fitPlot, fullPlot, movePlot, projectPlot } from "../../app/lib/plotViewport";

const frame = { x: 195, y: 286, radius: 150 };

describe("overhead plot navigation", () => {
  it("fits the horizon between floating controls without shifting the window centerline", () => {
    const portrait = fitPlot(390, 114, 526);
    expect(portrait.x).toBe(195);
    expect(portrait.y).toBe(320);
    expect(portrait.radius).toBeGreaterThan(170);
    expect(portrait.radius).toBeLessThan(195);

    const landscape = fitPlot(844, 50, 303);
    expect(landscape.y - landscape.radius).toBeGreaterThan(50);
    expect(landscape.y + landscape.radius).toBeLessThan(303);

    const desktop = fitPlot(1280, 135, 950, 720);
    expect(desktop.x).toBe(640);
    expect(desktop.radius).toBeLessThan(360);
    expect(fitPlot(320, 140, 146).radius).toBeGreaterThan(0);
  });

  it("keeps the same sky position under a moving pinch midpoint", () => {
    const from = { x: 140, y: 201 };
    const to = { x: 165, y: 186 };
    const zoomed = movePlot(fullPlot, frame, from, to, 2);
    const plot = projectPlot(frame, zoomed);
    expect(plot.radius).toBe(300);
    expect(plot.x + (from.x - frame.x) * 2).toBeCloseTo(to.x);
    expect(plot.y + (from.y - frame.y) * 2).toBeCloseTo(to.y);
  });

  it("bounds drags at the horizon and recenters when zooming all the way out", () => {
    const far = { x: -5000, y: 3000 };
    const view = movePlot(fullPlot, frame, frame, far, 20);
    expect(view.zoom).toBe(8);
    expect(Math.hypot(view.x, view.y)).toBeCloseTo(1);
    expect(movePlot(view, frame, frame, frame, 0.01)).toEqual(fullPlot);
    expect(movePlot(fullPlot, frame, frame, far, 1)).toEqual(fullPlot);
  });
});

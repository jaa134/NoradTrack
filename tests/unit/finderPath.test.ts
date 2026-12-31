import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { direction } from "../../app/lib/sky";
import { manualAxes, viewProjection } from "../../app/lib/pointing";
import { parseCatalog } from "../../app/lib/orbit";
import { drawFinderPath, finderPath } from "../../app/rendering/finderPath";
import { canvasContext } from "../fixtures/canvas";
import { findPasses } from "../fixtures/passes";

const viewport = { w: 390, h: 844 };
const { locate } = viewProjection(manualAxes(0, 10), viewport.w, viewport.h, 68);
const point = (time: number, az: number, el = 10) => ({ time, vector: direction(az, el) });

function render(path: ReturnType<typeof finderPath>, time: number, marker: ReturnType<typeof locate> | null = null) {
  const ctx = canvasContext();
  drawFinderPath({ ctx, ...viewport }, path, locate, time, marker);
  return ctx;
}

describe("Finder path", () => {
  const route = [point(0, 350), point(10, 357), point(20, 3), point(30, 10)];

  it("uses the exact rise, peak and end of a pass and never bridges below the horizon", () => {
    const station = parseCatalog(readFileSync("tests/fixtures/denver.csv", "utf8"))[0]!;
    const place = { lat: 39.75, lon: -105 };
    const pass = findPasses(station, place, Date.parse("2026-12-19T20:05Z")).find((p) => p.visible)!;
    const { start, peak, end } = pass;
    const arc = [
      { ...start, time: start.time - 1000 },
      { ...end, time: end.time + 1000 },
    ];
    const path = finderPath(arc, pass);
    expect(path).toEqual([start, peak, end].map(({ time, az, el }) => ({ time, vector: direction(az, el) })));

    const sample = { ...peak, az: 0, el: 10 };
    const gap = finderPath([sample, { ...sample, el: -1 }, sample], null);
    expect(gap[1]?.vector).toBeNull();
    expect(render(gap, 0).lineTo).not.toHaveBeenCalled();
  });

  it("leaves the canvas untouched while waiting for enough samples", () => {
    expect(render([], 0).save).not.toHaveBeenCalled();
    expect(render([point(1, 0)], 0).stroke).not.toHaveBeenCalled();
  });

  it("draws one continuous dashed path before the start and a solid path after the end", () => {
    const before = render(route, -1);
    expect(before.setLineDash.mock.calls).toEqual([[[7, 7]]]);
    expect(before.lineTo).toHaveBeenCalledTimes(3);
    expect(render(route, 31).setLineDash.mock.calls).toEqual([[[]]]);
  });

  it("splits the strokes at the marker between samples, including across north", () => {
    const marker = locate(direction(1, 10));
    const ctx = render(route, 15, marker);
    expect(ctx.setLineDash.mock.calls).toEqual([[[]], [[7, 7]]]);
    expect(ctx.lineTo).toHaveBeenCalledWith(marker.x, marker.y);
    expect(ctx.moveTo).toHaveBeenCalledWith(marker.x, marker.y);
    expect(ctx.restore).toHaveBeenCalledOnce();
  });

  it("keeps the strokes joined across north without a marker", () => {
    const start = point(0, 348);
    const end = point(20, 6, 32);
    const expected = locate(start.vector.clone().lerp(end.vector, 0.75));
    const ctx = render([start, end], 15);

    expect(ctx.moveTo.mock.calls[1]).toEqual([expect.closeTo(expected.x), expect.closeTo(expected.y)]);
    expect(ctx.lineTo.mock.calls[0]).toEqual(ctx.moveTo.mock.calls[1]);
  });

  it("joins at the exact sample time without drawing an extra segment", () => {
    const ctx = render(route, 10);
    const sample = locate(direction(357, 10));
    expect(ctx.lineTo).toHaveBeenCalledTimes(3);
    expect(ctx.lineTo.mock.calls[0]).toEqual([sample.x, sample.y]);
    expect(ctx.moveTo.mock.calls[1]).toEqual([sample.x, sample.y]);
  });

  it("clips a crossing to both edges even when neither endpoint is in view", () => {
    const crossing = [point(0, 271, 0), point(10, 89, 0)];
    const ctx = render(crossing, -1);
    const horizon = locate(direction(0, 0)).y;
    expect(ctx.moveTo).toHaveBeenCalledWith(expect.closeTo(0), expect.closeTo(horizon));
    expect(ctx.lineTo).toHaveBeenCalledWith(expect.closeTo(viewport.w), expect.closeTo(horizon));
  });

  it("keeps the visible trail when the satellite has moved above the top edge", () => {
    const ctx = render([point(0, 0), point(10, 0, 55), point(20, 0, 75)], 15);
    expect(ctx.lineTo).toHaveBeenCalledExactlyOnceWith(expect.closeTo(viewport.w / 2), expect.closeTo(0));
    expect(ctx.setLineDash.mock.calls).toEqual([[[]]]);
  });

  it("skips segments outside the same edge or past a corner", () => {
    expect(render([point(0, 30), point(10, 60)], -1).stroke).not.toHaveBeenCalled();
    expect(render([point(0, 325, 40), point(10, 0, 70)], -1).stroke).not.toHaveBeenCalled();
  });

  it("starts a new stroke when the route leaves the frame and returns", () => {
    const ctx = render([point(0, 0), point(10, 60), point(20, 5)], 30);
    expect(ctx.moveTo).toHaveBeenCalledTimes(2);
    expect(ctx.lineTo).toHaveBeenCalledTimes(2);
    expect(ctx.lineTo.mock.calls[0]![0]).toBeCloseTo(viewport.w);
    expect(ctx.moveTo.mock.calls[1]![0]).toBeCloseTo(viewport.w);
  });

  it("breaks behind the camera and resumes on the visible side", () => {
    const ctx = render([point(0, 350), point(10, 180), point(20, 10), point(30, 0)], -1);
    const last = locate(direction(0, 10));
    expect(ctx.lineTo).toHaveBeenCalledExactlyOnceWith(last.x, last.y);
  });

  it("never interpolates a missing marker across a break in the path", () => {
    const visible = point(0, 0);
    const behind = point(10, 180);
    const below = { time: 10, vector: null };

    expect(render([visible, behind], 5).lineTo).not.toHaveBeenCalled();
    expect(render([visible, below], 5).lineTo).not.toHaveBeenCalled();
  });
});

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { direction } from "../../app/lib/sky";
import { manualAxes, viewProjection } from "../../app/lib/pointing";
import { parseCatalog } from "../../app/lib/orbit";
import { drawFinderPath, finderPath } from "../../app/rendering/finderPath";
import { canvasContext } from "../fixtures/canvas";
import { findPasses } from "../fixtures/passes";

const { locate } = viewProjection(manualAxes(0, 10), 390, 844, 68);
const point = (time: number, az: number) => ({ time, vector: direction(az, 10) });

function render(path: ReturnType<typeof finderPath>, time: number) {
  const ctx = canvasContext();
  const marker = locate(direction(0, 10));
  drawFinderPath(ctx, path, locate, time, marker);
  return { ctx, marker };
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
    expect(render(gap, 0).ctx.lineTo).not.toHaveBeenCalled();
  });

  it("leaves the canvas untouched while waiting for enough samples", () => {
    expect(render([], 0).ctx.save).not.toHaveBeenCalled();
    expect(render([point(1, 0)], 0).ctx.stroke).not.toHaveBeenCalled();
  });

  it("draws one continuous dashed path before the start and a solid path after the end", () => {
    const before = render(route, -1);
    expect(before.ctx.setLineDash.mock.calls).toEqual([[[7, 7]]]);
    expect(before.ctx.lineTo).toHaveBeenCalledTimes(3);
    expect(render(route, 31).ctx.setLineDash.mock.calls).toEqual([[[]]]);
  });

  it("splits the strokes at the marker between samples, including across north", () => {
    const { ctx, marker } = render(route, 15);
    expect(ctx.setLineDash.mock.calls).toEqual([[[]], [[7, 7]]]);
    expect(ctx.lineTo).toHaveBeenCalledWith(marker.x, marker.y);
    expect(ctx.moveTo).toHaveBeenCalledWith(marker.x, marker.y);
    expect(ctx.restore).toHaveBeenCalledOnce();
  });

  it("breaks the line behind the camera", () => {
    const { ctx } = render([point(0, 350), point(10, 180), point(20, 10)], -1);
    expect(ctx.moveTo).toHaveBeenCalledTimes(2);
    expect(ctx.lineTo).not.toHaveBeenCalled();
  });
});

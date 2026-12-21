import { describe, expect, it } from "vitest";
import { clock, locationLabel, passMarks, satelliteName } from "../../app/lib/display";
import { finderPhase } from "../../app/lib/finderGuide";
import { pinLabel, type Box } from "../../app/rendering/mapLayers";
import type { Pass, Sample } from "../../app/lib/orbit";

const start = new Date(2026, 11, 19, 18, 3, 10).getTime();
const sample = (offset: number) => ({ time: start + offset }) as Sample;

const pass: Pass = {
  id: 25544,
  visible: true,
  start: sample(0),
  peak: sample(100000),
  end: sample(220000),
  endReason: "shadow",
};

describe("observing labels", () => {
  it("uses the same familiar names for all catalogs and keeps unknown names", () => {
    expect(satelliteName(48274, "CSS (TIANHE)")).toBe("Tiangong");
    expect(satelliteName(20580, "HST")).toBe("Hubble");
    expect(satelliteName(25544, "ISS (ZARYA)")).toBe("ISS");
    expect(satelliteName(123, "Example")).toBe("Example");
    expect(satelliteName(123)).toBe("NORAD 123");
    expect(locationLabel({ lat: 39.75, lon: -105 })).toBe("39.75° N · 105° W");
    expect(locationLabel({ lat: -12.3456, lon: 32 })).toBe("12.346° S · 32° E");
  });

  it("merges a peak at either edge and distinguishes events in one minute", () => {
    expect(clock(start)).toBe("18:03");
    expect(passMarks({ ...pass, peak: pass.start }).map((m) => m.label)).toEqual(["Start + peak", "Shadow"]);
    expect(passMarks({ ...pass, peak: pass.end }).map((m) => m.label)).toEqual(["Start", "Peak + shadow"]);

    expect(passMarks({ ...pass, peak: sample(15000) }).map((m) => m.text)).toEqual([
      "18:03:10",
      "18:03:25",
      "18:06:50",
    ]);
  });

  it("separates preview, approaching, visible and completed windows at exact boundaries", () => {
    expect(finderPhase(start, false, pass, null)).toBe("Preview");
    expect(finderPhase(start - 300001, true, pass, null)).toBe("Upcoming");
    expect(finderPhase(start - 300000, true, pass, null)).toBe("Approaching");
    expect(finderPhase(start, true, pass, null)).toBe("Visible now");
    const end = pass.end.time;
    expect(finderPhase(end, true, null, end)).toBe("Pass complete");
    expect(finderPhase(end + 20000, true, null, end)).toBe("Sky");

    expect(
      finderPhase(
        end + 20000,
        true,
        { ...pass, start: sample(260000), peak: sample(300000), end: sample(340000) },
        end,
      ),
    ).toBe("Approaching");
  });

  it("keeps competing captions clear of the pins, toolbar and each other", () => {
    const boxes: Box[] = [
      { left: 0, right: 340, top: 0, bottom: 44 },
      { left: 158, right: 182, top: 48, bottom: 72 },
    ];
    const first = pinLabel(170, 60, 86, 340, 500, boxes)!;
    const second = pinLabel(170, 60, 68, 340, 500, boxes)!;
    expect(first.x).toBeGreaterThan(182);
    expect(second.x).toBeLessThan(158);
    expect(boxes).toHaveLength(4);
    expect(pinLabel(20, 10, 80, 340, 500, boxes)).toBeUndefined();
    expect(pinLabel(-1, 250, 80, 340, 500, boxes)).toBeUndefined();
  });
});

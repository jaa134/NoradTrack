// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { usePlotNavigation } from "../../app/composables/usePlotNavigation";
import { overheadPoint } from "../../app/lib/horizon";
import type { Point } from "../../app/lib/plotViewport";

const frame = { x: 195, y: 286, radius: 150 };

function setup(selected?: Point) {
  const request = vi.fn();
  const plot = usePlotNavigation(request, () => selected);
  const canvas = document.createElement("canvas");
  canvas.setPointerCapture = vi.fn();
  canvas.getBoundingClientRect = () => new DOMRect(30, 55, 390, 600);
  Object.defineProperty(canvas, "clientHeight", { value: 600 });

  for (const [type, handler] of Object.entries(plot.events)) {
    canvas.addEventListener(type, handler as EventListener);
  }

  function pointer(type: keyof HTMLElementEventMap, id: number, x: number) {
    const { left, top } = canvas.getBoundingClientRect();
    canvas.dispatchEvent(new PointerEvent(type, { pointerId: id, clientX: x + left, clientY: frame.y + top }));
  }

  function touch(type: "touchstart" | "touchmove" | "touchend" | "touchcancel", ...positions: number[]) {
    const { left, top } = canvas.getBoundingClientRect();
    const targetTouches = positions.map((x) => ({ clientX: x + left, clientY: frame.y + top }));
    const event = Object.assign(new Event(type, { cancelable: true }), { targetTouches });
    canvas.dispatchEvent(event);
    return event.defaultPrevented;
  }

  function key(key: string, options: KeyboardEventInit = {}) {
    const event = new KeyboardEvent("keydown", { key, cancelable: true, ...options });
    canvas.dispatchEvent(event);
    return event.defaultPrevented;
  }

  function wheel(deltaY: number, deltaMode: number, ctrlKey = false) {
    const event = new WheelEvent("wheel", {
      cancelable: true,
      clientX: frame.x + 50,
      clientY: frame.y,
      deltaMode,
      deltaY,
      ctrlKey,
    });
    canvas.dispatchEvent(event);
    return event.defaultPrevented;
  }

  const projection = () => plot.project(frame);
  projection();
  return { canvas, plot, request, pointer, touch, key, wheel, projection };
}

describe("plot gestures", () => {
  it("leaves trackpad gestures alone before and after a touchscreen pinch", () => {
    const { canvas, touch } = setup();
    const allowed = () => canvas.dispatchEvent(new Event("gesturestart", { cancelable: true }));

    expect(allowed()).toBe(true);
    touch("touchstart", 140);
    // Safari can start a gesture before delivering the second touchstart.
    expect(allowed()).toBe(false);
    touch("touchstart", 140, 200);
    touch("touchend");
    expect(allowed()).toBe(true);
  });

  it("keeps the pinch anchored when Safari cancels the corresponding pointers", () => {
    const { plot, pointer, touch, projection } = setup();
    const x = frame.x - 20;
    pointer("pointerdown", 1, x - 30);
    expect(touch("touchstart", x - 30)).toBe(false);
    pointer("pointerdown", 2, x + 30);
    expect(touch("touchstart", x - 30, x + 30)).toBe(true);
    pointer("pointercancel", 1, x - 30);
    pointer("pointercancel", 2, x + 30);

    expect(touch("touchmove", x - 60, x + 60)).toBe(true);
    expect(projection()).toEqual({ ...frame, x: frame.x + 20, radius: 300 });

    touch("touchend", x - 60);
    touch("touchmove", x - 50);
    touch("touchend");
    expect(projection()).toEqual({ ...frame, x: frame.x + 30, radius: 300 });
    expect(plot.wasTap()).toBe(false);
  });

  it("discards canceled and reset touches and accepts the next tap", () => {
    const { plot, pointer, touch, projection } = setup();
    touch("touchstart", 140, 200);
    touch("touchmove", 110, 230);
    plot.reset();
    touch("touchmove", 80, 260);
    expect(projection()).toEqual(frame);

    touch("touchstart", 140, 200);
    touch("touchcancel");
    expect(plot.wasTap()).toBe(false);
    pointer("pointerdown", 3, 140);
    pointer("pointerup", 3, 140);
    expect(plot.wasTap()).toBe(true);
  });

  it("continues panning with the remaining finger without jumping or selecting a dot", () => {
    const { plot, pointer, projection } = setup();
    pointer("pointerdown", 1, frame.x - 30);
    pointer("pointerdown", 2, frame.x + 30);
    pointer("pointerdown", 3, frame.x + 90);
    pointer("pointermove", 1, frame.x - 60);
    pointer("pointermove", 2, frame.x + 60);
    expect(projection()).toEqual({ ...frame, radius: 300 });

    pointer("pointerup", 2, frame.x + 60);
    pointer("lostpointercapture", 2, frame.x + 60);
    pointer("pointermove", 1, frame.x - 40);
    pointer("pointerup", 1, frame.x - 40);
    expect(projection()).toEqual({ ...frame, radius: 300, x: frame.x + 20 });
    expect(plot.wasTap()).toBe(false);
  });

  it.each(["pointercancel", "lostpointercapture"] as const)(
    "discards a gesture on %s and accepts a fresh tap",
    (end) => {
      const { plot, request, pointer } = setup();
      pointer("pointerdown", 1, 20);
      pointer(end, 1, 20);
      pointer("pointermove", 1, 100);
      expect(plot.wasTap()).toBe(false);
      pointer("pointerdown", 2, 120);
      pointer("pointermove", 2, 122);
      pointer("pointerup", 2, 122);
      expect(plot.wasTap()).toBe(true);
      expect(request).not.toHaveBeenCalled();
    },
  );

  it("suppresses a drag at full extent and ignores a finger still down after reset", () => {
    const { plot, pointer, key, projection } = setup();
    pointer("pointerdown", 1, 20);
    pointer("pointermove", 1, 80);
    expect(plot.wasTap()).toBe(false);
    expect(projection()).toEqual(frame);

    key("Home");
    key("=");
    pointer("pointermove", 1, 120);
    expect(projection()).toEqual({ ...frame, radius: 300 });
  });

  it.each([
    [0, 240],
    [1, 15],
    [2, 0.4],
  ])("anchors wheel zoom at the cursor in delta mode %i", (mode, amount) => {
    const { wheel, projection } = setup();
    expect(wheel(0, mode)).toBe(false);
    expect(wheel(-amount, mode)).toBe(true);
    const { radius, x } = projection();
    expect(radius).toBeCloseTo(frame.radius * Math.exp(0.48));
    expect(x + radius / 3).toBeCloseTo(frame.x + 50);
    wheel(amount * 2, mode);
    expect(projection()).toEqual(frame);
  });

  it("handles trackpad pinches reported as small control-wheel deltas at the same anchor", () => {
    const pinch = setup();
    const scroll = setup();
    pinch.wheel(-20, 0, true);
    scroll.wheel(-20, 0);
    const { x, radius } = pinch.projection();
    expect(radius).toBeGreaterThan(scroll.projection().radius);
    expect(x + radius / 3).toBeCloseTo(frame.x + 50);
  });
});

describe("plot keyboard controls", () => {
  it("keeps north up, pans only when zoomed and leaves browser shortcuts alone", () => {
    const { request, key, projection } = setup();
    expect(key("ArrowLeft")).toBe(false);
    expect(key("+", { ctrlKey: true })).toBe(false);
    expect(key("=", { metaKey: true })).toBe(false);
    expect(key("ArrowRight", { altKey: true })).toBe(false);
    expect(request).not.toHaveBeenCalled();

    key("+");
    key("ArrowRight");
    key("ArrowUp");
    expect(projection()).toEqual({ x: frame.x - 36, y: frame.y + 36, radius: 300 });
    key("0");
    expect(projection()).toEqual(frame);
  });

  it("keeps the selected pass centered after keyboard zoom and resize", () => {
    const [x, y] = overheadPoint(42, 12);
    const { plot, key } = setup({ x, y });
    key("+");

    const landscape = { x: 422, y: 180, radius: 70 };
    const zoomed = plot.project(landscape);
    const [dx, dy] = overheadPoint(42, 12, zoomed.radius);
    expect(zoomed.x + dx).toBeCloseTo(landscape.x);
    expect(zoomed.y + dy).toBeCloseTo(landscape.y);
    key("-");
    expect(plot.project(landscape)).toEqual(landscape);
  });
});

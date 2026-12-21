import { createPinia, setActivePinia } from "pinia";
import { ref } from "vue";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bindSceneInput } from "../../app/rendering/sceneInput";
import { useTracker } from "../../app/stores/tracker";
import { includes } from "../../app/lib/orbit";

const objects = [
  { id: 25544, name: "ISS (ZARYA)" },
  { id: 48274, name: "CSS (TIANHE)" },
  { id: 123, name: "STARLINK-123" },
  { id: 456, name: "NAVSTAR 42" },
  { id: 789, name: "GPS 8" },
].map((o) => ({ ...o, period: 90, code: "", inclination: 30, epoch: 1000 }));

it("filters station, constellation, favorite and surface-only groups without losing catalog order", () => {
  const ids = (group: Parameters<typeof includes>[1]) =>
    objects.filter((o) => includes(o, group, [456, 123])).map((o) => o.id);
  expect(ids("stations")).toEqual([25544, 48274]);
  expect(ids("starlink")).toEqual([123]);
  expect(ids("gps")).toEqual([456, 789]);
  expect(ids("saved")).toEqual([123, 456]);
  expect(ids("none")).toEqual([]);
  expect(ids("all")).toEqual(objects.map((o) => o.id));
});

function setup() {
  const s = useTracker();
  s.catalogue = objects.slice(0, 2);
  s.data = { id: 0, points: new Float32Array([0.12, 0, 1.1, 0, 0, 1.1]), count: 2, time: s.time, detail: null };
  const aim = ref({ yaw: 0, pitch: 0 });
  const recenter = vi.fn();
  const canvas = {
    clientWidth: 400,
    clientHeight: 200,
    setPointerCapture: vi.fn(),
    getBoundingClientRect: () => ({ width: 400, height: 200, left: 10, top: 20 }),
  } as unknown as HTMLCanvasElement;
  const unbind = bindSceneInput(
    canvas,
    s,
    aim,
    recenter,
    () => s.mode === "Ride",
    (p) => p,
  );
  const pointer = (x: number, y = 120, pointerType = "mouse") =>
    ({ clientX: x, clientY: y, pointerType, isPrimary: true, pointerId: 1 }) as PointerEvent;

  function click(x: number, type?: string) {
    const e = pointer(x, 120, type);
    canvas.onpointerdown!(e);
    canvas.onpointerup!(e);
  }

  return { s, canvas, aim, recenter, pointer, click, unbind };
}

describe("scene input", () => {
  let t: ReturnType<typeof setup>;

  beforeEach(() => {
    setActivePinia(createPinia());
    t = setup();
  });

  afterEach(() => {
    t.unbind();
    t.s.$dispose();
  });

  it("chooses the closest visible object, using a larger hit area for a tap", () => {
    t.click(197);
    expect(t.s.panel).toBeNull();
    t.click(197, "touch");
    expect(t.s.selected).toBe(48274);
    expect(t.s.panel).toBe("Details");
    t.s.group = "none";
    t.click(210);
    expect(t.s.panel).toBeNull();
  });

  it("ignores drags, cancelled gestures and camera tours", () => {
    const { canvas, pointer } = t;
    canvas.onpointerdown!(pointer(110));
    canvas.onpointerup!(pointer(210));
    expect(t.s.panel).toBeNull();
    canvas.onpointerdown!(pointer(210));
    canvas.onpointercancel!(pointer(210));
    canvas.onpointerup!(pointer(210));
    expect(t.s.panel).toBeNull();
    t.s.startTour();
    t.click(210);
    expect(t.s.panel).toBeNull();
  });

  it("leaves Chase on drag, limits pitch and recenters with Home", () => {
    t.s.changeMode("Ride");
    t.s.lens = "Chase";
    const { canvas, pointer } = t;
    canvas.onpointerdown!(pointer(210));
    canvas.onpointermove!(pointer(310, 420));
    expect(t.s.lens).toBe("Ahead");
    expect(t.aim.value).toEqual({ yaw: -30, pitch: 85 });
    const preventDefault = vi.fn();
    canvas.onkeydown!({ key: "ArrowDown", preventDefault } as unknown as KeyboardEvent);
    expect(t.aim.value.pitch).toBe(79);
    expect(preventDefault).toHaveBeenCalledOnce();
    canvas.onkeydown!({ key: "Home" } as KeyboardEvent);
    expect(t.recenter).toHaveBeenCalledWith("Ahead");
    t.unbind();
    expect(canvas.onkeydown).toBeNull();
    expect(canvas.onpointerdown).toBeNull();
  });
});

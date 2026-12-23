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
  const zoom = ref(1);
  const recenter = vi.fn();
  const pickSurface = vi.fn();
  const canvas = Object.assign(new EventTarget(), {
    clientWidth: 400,
    clientHeight: 200,
    setPointerCapture: vi.fn(),
    getBoundingClientRect: () => ({ width: 400, height: 200, left: 10, top: 20 }),
  }) as unknown as HTMLCanvasElement;

  const unbind = bindSceneInput(canvas, s, {
    aim,
    zoom,
    recenter,
    ride: () => s.mode === "Ride",
    project: (p) => p,
    pickSurface,
    canPick: () => true,
  });

  const pointer = (x: number, y = 120, pointerType = "mouse") =>
    ({ button: 0, clientX: x, clientY: y, pointerType, isPrimary: true, pointerId: 1 }) as PointerEvent;

  function click(x: number, type?: string) {
    const e = pointer(x, 120, type);
    canvas.onpointerdown!(e);
    canvas.onpointerup!(e);
  }

  return { s, canvas, aim, zoom, recenter, pickSurface, pointer, click, unbind };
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

  it("picks the surface with the compact Ride catalog and ignores drags that return to the start", () => {
    t.s.changeMode("Ride");
    t.s.data!.slots = [0];
    const { canvas, pointer, pickSurface } = t;
    t.click(210, "touch");
    expect(pickSurface).toHaveBeenCalledWith(0, 0);

    canvas.onpointerdown!(pointer(210));
    canvas.onpointermove!(pointer(270));
    canvas.onpointerup!(pointer(210));
    expect(pickSurface).toHaveBeenCalledOnce();
  });

  it("cancels Ride selection on a second finger, lost capture or a lens change", () => {
    const { s, canvas, pointer, pickSurface } = t;
    s.changeMode("Ride");
    const first = pointer(210, 120, "touch");
    const second = { ...first, pointerId: 2, isPrimary: false };

    canvas.onpointerdown!(first);
    canvas.onpointerdown!(second);
    canvas.onpointermove!(pointer(350));
    canvas.onpointerup!(first);
    expect(t.aim.value.yaw).toBe(0);

    canvas.onpointerdown!(first);
    canvas.onlostpointercapture!(first);
    canvas.onpointerup!(first);

    canvas.onpointerdown!(first);
    s.lens = "Down";
    canvas.onpointerup!(first);
    expect(pickSurface).not.toHaveBeenCalled();

    canvas.onpointerdown!(first);
    canvas.onpointerup!(second);
    canvas.onpointerup!(first);
    expect(pickSurface).toHaveBeenCalledOnce();
  });

  it("ignores secondary mouse buttons on both the globe and Ride", () => {
    const { s, canvas, pointer } = t;
    const secondary = { ...pointer(210), button: 2 };
    canvas.onpointerdown!(secondary);
    canvas.onpointerup!(secondary);
    expect(s.panel).toBeNull();

    s.changeMode("Ride");
    canvas.onpointerdown!(secondary);
    canvas.onpointermove!(pointer(280));
    canvas.onpointerup!(secondary);
    expect(t.aim.value.yaw).toBe(0);
    expect(t.pickSurface).not.toHaveBeenCalled();
  });

  it("handles wheel zoom only in Chase and leaves browser shortcuts available", () => {
    const { s, canvas, zoom, unbind } = t;

    function scrollUp() {
      const event = Object.assign(new Event("wheel", { cancelable: true }), { deltaMode: 1, deltaY: -5 });
      canvas.dispatchEvent(event);
      return event.defaultPrevented;
    }

    expect(scrollUp()).toBe(false);
    s.changeMode("Ride");
    s.lens = "Ahead";
    expect(scrollUp()).toBe(false);
    s.lens = "Chase";

    const preventDefault = vi.fn();

    for (const modifier of ["metaKey", "ctrlKey"]) {
      canvas.onkeydown!({ key: "+", [modifier]: true, preventDefault } as unknown as KeyboardEvent);
    }

    expect(preventDefault).not.toHaveBeenCalled();
    expect(zoom.value).toBe(1);
    expect(scrollUp()).toBe(true);
    expect(zoom.value).toBeGreaterThan(1);

    unbind();
    expect(scrollUp()).toBe(false);
  });

  it("limits pinch zoom to Chase and ignores the remaining finger after a pinch", () => {
    const { s, canvas, pointer, pickSurface, aim, zoom } = t;
    s.changeMode("Ride");

    const first = pointer(100, 120, "touch");
    const second = { ...pointer(200, 120, "touch"), pointerId: 2, isPrimary: false };

    const stretch = () => {
      canvas.onpointerdown!(first);
      canvas.onpointerdown!(second);
      canvas.onpointermove!({ ...second, clientX: 580 });
      canvas.onpointerup!(second);
      canvas.onpointermove!({ ...first, clientX: 130 });
      canvas.onpointerup!(first);
    };

    for (const lens of ["Ahead", "Down"] as const) {
      s.lens = lens;
      stretch();
      expect(zoom.value).toBe(1);
    }

    s.lens = "Chase";
    stretch();
    expect(zoom.value).toBe(3.5);
    expect(aim.value).toEqual({ pitch: 0, yaw: 0 });
    expect(pickSurface).not.toHaveBeenCalled();

    const key = { key: "-", preventDefault: vi.fn() } as unknown as KeyboardEvent;
    for (let i = 0; i < 20; i++) canvas.onkeydown!(key);
    expect(zoom.value).toBe(0.65);
  });

  it.each(["cancel", "lens change"] as const)("starts a fresh pinch after a %s", (interruption) => {
    const { s, canvas, pointer, zoom, pickSurface } = t;
    s.changeMode("Ride");
    const first = pointer(100, 120, "touch");
    const second = { ...pointer(200, 120, "touch"), pointerId: 2, isPrimary: false };

    canvas.onpointerdown!(first);
    canvas.onpointerdown!(second);

    if (interruption === "cancel") {
      canvas.onpointercancel!(second);
    } else {
      s.lens = "Ahead";
      canvas.onpointermove!(second);
      s.lens = "Chase";
    }

    canvas.onpointermove!({ ...first, clientX: 140 });
    canvas.onpointerup!(first);
    expect(zoom.value).toBe(1);
    expect(pickSurface).not.toHaveBeenCalled();

    canvas.onpointerdown!(first);
    canvas.onpointerdown!(second);
    canvas.onpointermove!({ ...second, clientX: 250 });
    expect(zoom.value).toBe(1.5);
  });

  it("opens Ride in Chase, orbits the craft with drags and arrow keys and recenters with Home", () => {
    t.s.changeMode("Ride");
    expect(t.s.lens).toBe("Chase");

    const { canvas, pointer } = t;
    canvas.onpointerdown!(pointer(210));
    canvas.onpointermove!(pointer(310, 420));
    expect(t.s.lens).toBe("Chase");
    expect(t.aim.value.yaw).toBe(55);
    const pitch = t.aim.value.pitch;
    canvas.onpointermove!(pointer(310, 410));
    expect(t.aim.value.pitch).toBeCloseTo(pitch + 7.5);
    canvas.onpointerup!(pointer(310, 410));
    const preventDefault = vi.fn();
    canvas.onkeydown!({ key: "ArrowDown", preventDefault } as unknown as KeyboardEvent);
    expect(t.aim.value.pitch).toBeCloseTo(pitch + 1.5);
    expect(t.s.lens).toBe("Chase");
    expect(preventDefault).toHaveBeenCalledOnce();
    canvas.onkeydown!({ key: "Home", preventDefault } as unknown as KeyboardEvent);
    expect(preventDefault).toHaveBeenCalledTimes(2);
    expect(t.recenter).toHaveBeenCalledOnce();
    t.unbind();
    expect(canvas.onkeydown).toBeNull();
    expect(canvas.onpointerdown).toBeNull();
  });
});

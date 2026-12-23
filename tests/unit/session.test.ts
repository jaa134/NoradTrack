import { describe, expect, it, vi, afterEach } from "vitest";
import { effectScope, nextTick, shallowRef } from "vue";
import { createPinia, setActivePinia } from "pinia";
import { useTracker } from "../../app/stores/tracker";
import { preferenceState } from "../../app/tracking/preferences";
import { playback } from "../../app/tracking/playback";
import type { Pass } from "../../app/lib/orbit";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("device preferences", () => {
  it("restores valid choices, discarding invalid IDs, duplicate favorites and unsupported effects", () => {
    vi.stubGlobal("localStorage", {
      getItem: () =>
        JSON.stringify({
          saved: [25544, -12, 0, 25544, "48274", 2.5, 48274],
          style: "Atlas",
          sun: false,
          earthFX: { terrain: false, volume: "no", quality: "Ultra" },
        }),
    });

    const scope = effectScope();
    const prefs = scope.run(preferenceState)!;
    prefs.restore();
    scope.stop();
    expect(prefs.saved.value).toEqual([25544, 48274]);
    expect(prefs.style.value).toBe("Atlas");
    expect(prefs.showSun.value).toBe(false);
    expect(prefs.earthFX.value).toMatchObject({ quality: "Auto", terrain: false, volume: true });
  });

  it("round-trips nested preferences and favorites without saving the observer or forecast", async () => {
    let stored = "";

    vi.stubGlobal("localStorage", {
      getItem: () => stored,
      setItem: (_key: string, value: string) => {
        stored = value;
      },
    });

    setActivePinia(createPinia());
    const s = useTracker();
    s.observe({ lat: 39.75, lon: -105, elevation: 1609 });
    s.earthFX.quality = "High";
    s.earthFX.lightning = true;
    s.rideLabels = false;
    s.haptics = true;
    s.toggleSaved(25544);
    await nextTick();
    const copy = preferenceState();
    copy.restore();
    expect(copy.saved.value).toEqual([25544]);
    expect(copy.earthFX.value).toMatchObject({ quality: "High", lightning: true });
    expect(copy.rideLabels.value).toBe(false);
    expect(copy.haptics.value).toBe(true);
    expect(stored).not.toMatch(/39\.75|-105|1609|place|passes|observer/);
    s.$dispose();
  });

  it("allows session changes when a saved preference is malformed and writes are blocked", async () => {
    const setItem = vi.fn(() => {
      throw new Error("quota");
    });
    vi.stubGlobal("localStorage", { getItem: () => "{", setItem });
    const prefs = preferenceState();
    prefs.restore();
    expect(prefs.saved.value).toEqual([]);
    prefs.power.value = true;
    await nextTick();
    expect(setItem).toHaveBeenCalledOnce();
    expect(prefs.lightGraphics.value).toBe(true);
  });

  it("respects the device's data saver in Auto and lets battery saver take priority", () => {
    vi.stubGlobal("navigator", { connection: { saveData: true } });
    const prefs = preferenceState();
    expect(prefs.lightGraphics.value).toBe(true);
    prefs.earthFX.value.quality = "High";
    expect(prefs.lightGraphics.value).toBe(false);
    prefs.power.value = true;
    expect(prefs.lightGraphics.value).toBe(true);
  });
});

describe("playback and selection", () => {
  it("skips hidden updates and resynchronizes to the device clock when going live", () => {
    vi.useFakeTimers({ now: 10000 });
    const doc = { hidden: true };
    vi.stubGlobal("document", doc);
    const post = vi.fn();
    const clock = playback(
      shallowRef<Pass | null>(null),
      post,
      () => 10000,
      () => 1000,
    );
    vi.advanceTimersByTime(30000);
    clock.run();
    expect(post).not.toHaveBeenCalled();
    expect(clock.time.value).toBe(10000);
    doc.hidden = false;
    clock.run();
    expect(clock.time.value).toBe(40000);
    expect(post).toHaveBeenCalledOnce();
    clock.jump(30000, -10);
    vi.advanceTimersByTime(500);
    clock.run();
    expect(clock.time.value).toBe(25000);
    clock.realtime();
    expect(clock.time.value).toBe(Date.now());
    expect(clock.live.value).toBe(true);
    expect(clock.rate.value).toBe(1);
  });

  it("clears Ride without forgetting favorites or leaving the planner locked to one object", () => {
    setActivePinia(createPinia());
    const s = useTracker();
    s.changeMode("Ride");
    s.planner.single = true;
    s.toggleSaved(s.selected);
    s.select(0, false);
    expect(s.mode).toBe("Globe");
    expect(s.saved).toEqual([25544]);
    expect(s.planner.single).toBe(false);
    s.changeMode("Ride");
    expect(s.selected).toBe(25544);
    s.toggleSaved(s.selected);
    expect(s.saved).toEqual([]);
    s.$dispose();
  });

  it("restores the originating viewpoint after cancelling a planner map pick", () => {
    setActivePinia(createPinia());
    const s = useTracker();
    s.changeMode("Ride");
    s.panel = "Passes";
    s.panel = "Location";
    s.pickLocation();
    expect(s.mode).toBe("Map");
    s.cancelPick();
    expect(s.mode).toBe("Ride");
    expect(s.panel).toBe("Passes");
    expect(s.picking).toBe(false);
    expect(s.place).toBeNull();
    s.$dispose();
  });
});

// @vitest-environment jsdom
import { enableAutoUnmount, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { nextTick } from "vue";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { canvasContext } from "../fixtures/canvas";
import RadarView from "../../app/components/RadarView.vue";
import PlotReset from "../../app/components/PlotReset.vue";
import { useTracker } from "../../app/stores/tracker";

enableAutoUnmount(afterEach);

beforeEach(() => {
  setActivePinia(createPinia());
  vi.useFakeTimers();

  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function mountRadar() {
  const s = useTracker();
  s.place = { lat: 41.478, lon: -81.818 };
  s.changeMode("Radar");

  s.catalogue = [25544, 48274].map((id) => ({
    id,
    name: String(id),
    code: "",
    period: 90,
    inclination: 45,
    epoch: s.now,
  }));

  const contact = { az: 0, el: 45, low: true, visible: false, lit: true };

  s.data = {
    id: s.selected,
    count: 2,
    detail: null,
    time: s.now,
    points: new Float32Array(6),
    contacts: [
      { ...contact, index: 0 },
      { ...contact, index: 1, visible: true },
    ],
  };

  const wrapper = mount(RadarView, { global: { components: { PlotReset } } });
  return { s, wrapper };
}

it("opens the location panel from the coordinates and describes live and simulated sightings", async () => {
  const { wrapper, s } = mountRadar();
  await nextTick();
  const location = wrapper.get(".radar-place");
  const heading = wrapper.get(".radar-heading");
  expect(location.text()).toBe("41.478° N · 81.818° W");
  expect(heading.text()).toBe("No matching passes");
  s.calculating = true;
  await nextTick();
  expect(heading.text()).toBe("Upcoming sightings");
  s.jump(s.now);
  await nextTick();
  expect(heading.text()).toContain("Live pass times");
  await location.trigger("click");
  expect(s.panel).toBe("Location");
  expect(wrapper.find(".radar-dock").exists()).toBe(false);
});

it("picks the topmost overlapping contact and drops hidden contacts after filtering", async () => {
  const context = canvasContext();
  const { s, wrapper } = mountRadar();
  const canvas = wrapper.get("canvas");

  Object.defineProperties(canvas.element, {
    clientWidth: { value: 342 },
    clientHeight: { value: 342 },
    getContext: { value: () => context },
  });

  vi.spyOn(wrapper.get(".radar-scope").element, "getBoundingClientRect").mockReturnValue(
    new DOMRect(0.25, 0, 341.5, 342),
  );

  // Both contacts are halfway from zenith to north on a roughly 150px radius plot.
  async function pick() {
    await nextTick();
    vi.advanceTimersByTime(20);
    await canvas.trigger("click", { clientX: 171, clientY: 96 });
  }

  await pick();
  expect(context.translate).toHaveBeenCalledWith(171, 171);
  expect(s.panel).toBe("Details");
  expect(s.selected).toBe(25544);

  s.panel = null;
  s.radarFilter = "Visible";
  await pick();
  expect(s.selected).toBe(48274);
  expect(s.panel).toBe("Details");

  s.panel = null;
  s.radarFilter = "Favorites";
  await pick();
  expect(s.panel).toBeNull();
  expect(wrapper.get(".radar-guide").text()).toBe("No favorites overhead");
});

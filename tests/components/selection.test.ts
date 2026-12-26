// @vitest-environment jsdom
import { enableAutoUnmount, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { nextTick } from "vue";
import { afterEach, beforeEach, expect, it } from "vitest";
import SatelliteSummary from "../../app/components/SatelliteSummary.vue";
import type { Sample } from "../../app/lib/orbit";
import { useTracker, type Mode } from "../../app/stores/tracker";

enableAutoUnmount(afterEach);
beforeEach(() => setActivePinia(createPinia()));

function mountSelection(view: Mode, el = 35) {
  const s = useTracker();
  s.place = { lat: 40, lon: -105 };
  s.changeMode(view);

  const detail: Sample = {
    lat: 1,
    lon: 2,
    time: s.now,
    az: 359.8,
    el,
    range: 680,
    height: 422,
    speed: 7.661,
    lit: true,
    forward: [1, 0, 0],
    p: [0, 1, 0],
  };

  s.data = { id: s.selected, count: 1, time: s.now, detail, points: new Float32Array(3) };
  const wrapper = mount(SatelliteSummary);
  return { wrapper, s, detail };
}

it.each(["Globe", "Map", "Ride", "Sky", "Radar"] as const)(
  "offers details, favorite and clear on the same row in %s",
  async (view) => {
    const { wrapper, s } = mountSelection(view);
    const row = wrapper.get(".selection-row");
    expect(row.text()).toContain("ISS");
    expect(row.text()).toContain(view === "Sky" || view === "Radar" ? "N 0° · 35° up" : "422 km up · 7.66 km/s");

    await row.get(".quick").trigger("click");
    expect(wrapper.emitted("details")).toHaveLength(1);

    const favorite = row.get('[aria-label="Toggle favorite"]');
    await favorite.trigger("click");
    expect(favorite.attributes("aria-pressed")).toBe("true");
    await row.get('[aria-label="Clear selection"]').trigger("click");
    expect(s.selected).toBe(0);
    expect(s.saved).toContain(25544);
    expect(s.mode).toBe(view === "Ride" ? "Globe" : view);
  },
);

it("keeps Earth centering separate from Sky follow and ignores stale position samples", async () => {
  const { s, wrapper } = mountSelection("Map");
  s.focusHint = "Out of view";
  await nextTick();
  expect(wrapper.get(".where").text()).toBe("Out of view");

  const token = s.focusToken;
  await wrapper.get('[aria-label="Center selected satellite"]').trigger("click");
  expect(s.focusToken).toBe(token + 1);
  s.changeMode("Sky");
  await wrapper.setProps({ following: true });
  expect(wrapper.find(".recenter").exists()).toBe(false);

  const follow = wrapper.get('[aria-label="Follow satellite"]');
  expect(follow.attributes("aria-pressed")).toBe("true");
  await follow.trigger("click");
  expect(wrapper.emitted("follow")).toHaveLength(1);

  s.skyChart = true;
  await nextTick();
  expect(wrapper.find('[aria-label="Follow satellite"]').exists()).toBe(false);
  s.select(48274);
  await nextTick();
  expect(wrapper.get(".object-text").text()).toBe("Tiangong");
  expect(wrapper.get(".selection-status").text()).toBe("Updating…");
});

it("keeps the live forecast and preview countdown exclusive to Sky", async () => {
  const { s, wrapper, detail } = mountSelection("Sky", -5);
  await nextTick();
  const start = s.now + 61 * 60000;

  s.passes = [
    {
      id: s.selected,
      visible: true,
      start: { ...detail, el: 10, time: start },
      peak: { ...detail, el: 60, time: start + 90000 },
      end: { ...detail, el: 20, time: start + 121000 },
      endReason: "shadow",
    },
  ];

  await nextTick();
  expect(wrapper.get(".up-next").text()).toBe("Next sighting in 1h 1m");
  await wrapper.get(".opportunity-action").trigger("click");
  expect(wrapper.get(".pass-back small").text()).toBe("Shadow in 31s");
  expect(wrapper.find(".opportunity-action").exists()).toBe(false);

  s.jump(start + 121000);
  await nextTick();
  expect(wrapper.get(".pass-back small").text()).toBe("Enters Earth’s shadow");
  s.changeMode("Radar");
  await nextTick();
  expect(wrapper.find(".pass-back").exists()).toBe(false);
  expect(wrapper.get(".selection-status").text()).toBe("Below the horizon");
});

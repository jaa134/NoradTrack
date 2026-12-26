// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { mount, enableAutoUnmount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { nextTick } from "vue";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useTracker } from "../../app/stores/tracker";
import { parseCatalog } from "../../app/lib/orbit";
import { assess } from "../../app/lib/planner";
import LayerGroup from "../../app/components/LayerGroup.vue";
import ObserverPanel from "../../app/components/ObserverPanel.vue";
import TonightPanel from "../../app/components/TonightPanel.vue";
import PanelStatus from "../../app/components/PanelStatus.vue";
import PlotReset from "../../app/components/PlotReset.vue";
import { findPasses } from "../fixtures/passes";

enableAutoUnmount(afterEach);
beforeEach(() => setActivePinia(createPinia()));

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("panels", () => {
  it("shows the current plot zoom only when there is a view to reset", async () => {
    const wrapper = mount(PlotReset, { props: { zoom: 1 } });
    expect(wrapper.find("button").exists()).toBe(false);

    await wrapper.setProps({ zoom: 2.67 });
    const button = wrapper.get("button");
    expect(button.attributes("aria-label")).toBe("Reset zoom · 2.7×");
    expect(button.text()).toBe("2.7×");
    await button.trigger("click");
    expect(wrapper.emitted("reset")).toHaveLength(1);

    await wrapper.setProps({ zoom: 1 });
    expect(wrapper.find("button").exists()).toBe(false);
  });

  it("links a layer switch to its content and restores its expanded state on reopening", async () => {
    const options = { props: { label: "Earth", hint: "Surface detail" }, slots: { default: "Clouds" } };
    const wrapper = mount(LayerGroup, options);
    const toggle = wrapper.get("button");
    expect(toggle.attributes("aria-controls")).toBe(wrapper.get(".layer-content").attributes("id"));
    expect(wrapper.text()).not.toContain("Clouds");
    await toggle.trigger("click");
    expect(toggle.attributes("aria-expanded")).toBe("true");
    expect(wrapper.text()).toContain("Clouds");
    wrapper.unmount();
    const next = mount(LayerGroup, options);
    expect(next.get("button").attributes("aria-expanded")).toBe("true");
    await next.get("button").trigger("click");
    expect(useTracker().layerSections).toEqual([]);
  });

  it("rejects invalid coordinates and elevation before accepting an observation point", async () => {
    const s = useTracker();
    s.panel = "Location";
    const wrapper = mount(ObserverPanel);
    const input = wrapper.findAll("input");
    const submit = () => wrapper.get("form").trigger("submit");
    await input[0]!.setValue("91");
    await input[1]!.setValue("-105");
    await submit();
    expect(wrapper.get("[role=status]").text()).toContain("latitude");
    expect(s.place).toBeNull();
    await input[0]!.setValue("0");
    await input[2]!.setValue("9100");
    await submit();
    expect(wrapper.text()).toContain("9,000");
    await input[2]!.setValue("-10");
    await submit();
    expect(s.place).toEqual({ lat: 0, lon: -105, elevation: -10 });
    expect(s.panel).toBe("Passes");
  });

  it("ignores a location result from a panel that has since closed", async () => {
    let report: PositionCallback | undefined;

    vi.stubGlobal("navigator", {
      geolocation: {
        getCurrentPosition: (callback: PositionCallback) => {
          report = callback;
        },
      },
    });

    const s = useTracker();
    s.panel = "Location";
    const wrapper = mount(ObserverPanel);
    await wrapper.get(".primary").trigger("click");
    expect(report).toBeDefined();
    wrapper.unmount();
    report!({ coords: { latitude: 12, longitude: 9, altitude: 0 } } as GeolocationPosition);
    expect(s.place).toBeNull();
  });

  it("announces loading and retryable failures, then clears the error on retry", async () => {
    const s = useTracker();
    s.place = { lat: 39.75, lon: -105 };
    s.panel = "Passes";
    await nextTick();
    s.calculating = true;
    const wrapper = mount(TonightPanel, { global: { components: { PanelStatus } } });
    expect(wrapper.get("[role=status]").text()).toContain("Calculating");
    s.checking = true;
    await nextTick();
    expect(wrapper.get("[role=status]").text()).toContain("Starlink");
    s.predictionError = true;
    s.calculating = false;
    await nextTick();
    const retry = vi.spyOn(s, "predict");
    await wrapper.get("[role=alert] button").trigger("click");
    expect(retry).toHaveBeenCalledOnce();
    expect(wrapper.find("[role=alert]").exists()).toBe(false);
  });

  it("ranks a real sighting and keeps the weekly list filtered to the selected object", async () => {
    const s = useTracker();
    const station = parseCatalog(readFileSync("tests/fixtures/denver.csv", "utf8"))[0]!;
    s.now = Date.parse("2026-12-19T20:05Z");
    s.place = { lat: 39.75, lon: -105 };
    s.panel = "Passes";
    await nextTick();
    const passes = findPasses(station, s.place, s.now);
    s.passes = passes;
    const wrapper = mount(TonightPanel, { global: { components: { PanelStatus } } });
    expect(wrapper.get(".sky-pick").text()).toContain("Tiangong");

    const visible = passes.filter((p) => p.visible);
    const { light, magnitude } = assess(visible[0]!, s.place);
    const estimate = `${light} · est. mag ${magnitude.toFixed(1)}`;
    expect(wrapper.get(".brightness").text()).toBe(`${light} · est. magnitude ${magnitude.toFixed(1)}`);
    expect(wrapper.get(".pass small").text()).toContain(estimate);

    await wrapper.findAll(".tonight-tabs button")[2]!.trigger("click");
    expect(s.days).toBe(7);
    s.passes = passes;
    s.planner.single = true;
    await nextTick();
    expect(wrapper.text()).toContain("No matching passes");
    s.selected = station.info.id;
    await nextTick();
    s.passes = passes;
    await nextTick();
    expect(wrapper.findAll(".forecast-entry")).toHaveLength(visible.length);
    expect(wrapper.get(".forecast-entry").text()).toContain(estimate);

    s.planner.filter = false;
    await nextTick();
    const entries = wrapper.findAll(".forecast-entry");
    expect(entries).toHaveLength(passes.length);
    expect(passes.some((pass) => !pass.visible)).toBe(true);

    for (const [index, entry] of entries.entries()) {
      const pass = passes[index]!;

      if (pass.visible) {
        const { light, magnitude } = assess(pass, s.place);
        expect(entry.text()).toContain(`${light} · est. mag ${magnitude.toFixed(1)}`);
      } else {
        expect(entry.text()).toContain("Outside viewing filters");
        expect(entry.text()).not.toContain("est. mag");
      }
    }
  });
});

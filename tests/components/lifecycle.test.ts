// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { mount, enableAutoUnmount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { defineComponent, h, nextTick, ref } from "vue";
import * as T from "three";
import { useTracker } from "../../app/stores/tracker";
import LaunchScreen from "../../app/components/LaunchScreen.vue";
import { useCanvas } from "../../app/composables/useCanvas";
import { useExplorerControls } from "../../app/composables/useExplorerControls";
import { useExplorerHistory } from "../../app/composables/useExplorerHistory";
import { useDeviceSession } from "../../app/composables/useDeviceSession";
import { observeContext, disposeScene } from "../../app/rendering/sceneLifecycle";

enableAutoUnmount(afterEach);

beforeEach(() => {
  setActivePinia(createPinia());
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("releases the explorer as soon as it is ready and cancels the loading deadline", async () => {
  vi.useFakeTimers();
  const intro = mount(LaunchScreen, { props: { ready: false } });
  expect(intro.emitted("finish")).toBeUndefined();

  await intro.setProps({ ready: true });
  expect(intro.emitted("finish")).toHaveLength(1);
  expect(vi.getTimerCount()).toBe(0);
});

it("lets the explorer take over after five seconds on a slow connection", () => {
  vi.useFakeTimers();
  const intro = mount(LaunchScreen, { props: { ready: false } });
  vi.advanceTimersByTime(4999);
  expect(intro.emitted("finish")).toBeUndefined();

  vi.advanceTimersByTime(1);
  expect(intro.emitted("finish")).toHaveLength(1);
});

it("cancels the launch deadline on unmount", () => {
  vi.useFakeTimers();
  const intro = mount(LaunchScreen, { props: { ready: false } });
  intro.unmount();
  expect(vi.getTimerCount()).toBe(0);
});

it("coalesces resizes, repaints on visibility and cancels queued work when unmounted", () => {
  vi.useFakeTimers();
  const disconnect = vi.fn(),
    observe = vi.fn(),
    paint = vi.fn();

  vi.stubGlobal(
    "ResizeObserver",
    class {
      disconnect = disconnect;
      observe = observe;
    },
  );

  const ctx = { setTransform: vi.fn(), clearRect: vi.fn() };

  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
    (() => ctx) as unknown as HTMLCanvasElement["getContext"],
  );

  vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  vi.stubGlobal("devicePixelRatio", 3);

  const wrapper = mount(
    defineComponent({
      setup() {
        const surface = ref<HTMLCanvasElement>();
        const request = useCanvas(surface, paint);
        return { surface, request };
      },
      template: "<canvas ref='surface'/>",
    }),
  );

  Object.defineProperties(wrapper.element, { clientWidth: { value: 250 }, clientHeight: { value: 200 } });
  expect(observe).toHaveBeenCalledOnce();

  wrapper.vm.request();
  wrapper.vm.request();
  vi.advanceTimersByTime(20);
  expect(paint).toHaveBeenCalledOnce();
  expect(ctx.setTransform).toHaveBeenCalledWith(2, 0, 0, 2, 0, 0);

  document.dispatchEvent(new Event("visibilitychange"));
  vi.advanceTimersByTime(20);
  expect(paint).toHaveBeenCalledTimes(2);

  const request = wrapper.vm.request;
  request();
  wrapper.unmount();
  request();
  vi.advanceTimersByTime(20);
  expect(disconnect).toHaveBeenCalled();
  expect(paint).toHaveBeenCalledTimes(2);
});

it("releases sensors and video when hidden, on page exit and on unmount", () => {
  const release = vi.fn();
  const wrapper = mount(
    defineComponent({
      setup() {
        useDeviceSession(release);
        return () => h("div");
      },
    }),
  );
  vi.spyOn(document, "hidden", "get").mockReturnValue(true);
  document.dispatchEvent(new Event("visibilitychange"));
  window.dispatchEvent(new Event("pagehide"));
  expect(release).toHaveBeenCalledTimes(2);
  wrapper.unmount();
  window.dispatchEvent(new Event("pagehide"));
  expect(release).toHaveBeenCalledTimes(3);
});

function mountControls(isLaunching = ref(false)) {
  const s = useTracker();
  const wrapper = mount(
    defineComponent({
      setup() {
        return useExplorerControls(s, isLaunching);
      },
      template: "<input/>",
    }),
    { attachTo: document.body },
  );

  function key(key: string, options: KeyboardEventInit = {}) {
    const event = new KeyboardEvent("keydown", { key, cancelable: true, ...options });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  }

  return { s, wrapper, key };
}

it("activates global shortcuts only once the launch screen clears", () => {
  const isLaunching = ref(true);
  const { s, key } = mountControls(isLaunching);

  key(" ", { code: "Space" });
  key("4");
  expect(s.live).toBe(true);
  expect(s.mode).toBe("Globe");

  isLaunching.value = false;
  key(" ", { code: "Space" });
  key("4");
  expect(s.rate).toBe(0);
  expect(s.mode).toBe("Sky");
});

it("handles keyboard navigation, ignores typing and removes shortcuts on unmount", async () => {
  const { s, wrapper, key } = mountControls();
  await wrapper.trigger("keydown", { key: "l" });

  key("l", { ctrlKey: true });
  key("l", { isComposing: true });
  expect(s.panel).toBeNull();

  key("2");
  expect(s.mode).toBe("Map");
  key("l");
  expect(s.panel).toBe("Layers");
  await nextTick();
  key("Escape");
  expect(s.panel).toBeNull();

  wrapper.vm.setTimeline(true);
  key("Escape");
  expect(wrapper.vm.expanded).toBe(false);

  key(" ", { code: "Space" });
  expect(s.rate).toBe(0);
  key("b");
  expect(wrapper.vm.collapsed).toBe(true);

  wrapper.vm.toggleClean();
  key("/");
  expect(s.panel).toBe("Search");
  key("Escape");
  key("t");
  expect(s.panel).toBe("Passes");
  key("Escape");

  wrapper.unmount();
  key("l");
  expect(s.panel).toBeNull();
});

it.each(["Map", "Globe"] as const)(
  "keeps %s shortcuts available with controls hidden and respects browser zoom",
  async (mode) => {
    const { s, wrapper, key } = mountControls();
    s.changeMode(mode);
    const { zoomToken, homeToken } = s;

    await wrapper.trigger("keydown", { key: "+" });
    expect(key("=", { metaKey: true })).toBe(false);
    expect(key("-", { ctrlKey: true })).toBe(false);
    expect(s.zoomToken).toBe(zoomToken);

    key("l");
    expect(key("+")).toBe(false);
    expect(key("Home")).toBe(false);
    wrapper.vm.toggleClean();
    expect(s.panel).toBeNull();
    expect(wrapper.vm.clean).toBe(true);
    expect(key("=")).toBe(true);
    expect(s.zoomToken).toBe(zoomToken + 1);
    expect(key("-")).toBe(true);
    expect(s.zoomToken).toBe(zoomToken);
    expect(key("Home")).toBe(true);
    expect(s.homeToken).toBe(homeToken + 1);
  },
);

it("leaves zoom and Home to the active camera outside the Earth view", () => {
  const { s, key, wrapper } = mountControls();
  const { zoomToken, homeToken } = s;

  function expectInactive() {
    expect(wrapper.vm.showFitEarth).toBe(false);
    expect(key("+")).toBe(false);
    expect(key("Home")).toBe(false);
  }

  s.visitMoon();
  expectInactive();
  s.visitMoon();
  s.polarFocus = true;
  expectInactive();
  s.place = { lat: 0, lon: 0 };

  for (const mode of ["Radar", "Sky", "Ride"] as const) {
    s.changeMode(mode);
    expectInactive();
  }

  s.startTour();
  expect(key("+")).toBe(false);
  expect(key("Home")).toBe(false);
  expect(s.zoomToken).toBe(zoomToken);
  expect(s.homeToken).toBe(homeToken);
});

it("preserves a pending satellite change when the timeline pauses", async ({ onTestFinished }) => {
  const original = location.href;
  onTestFinished(() => history.replaceState(null, "", original));
  history.replaceState(null, "", "/?sat=25544&view=Globe");

  const router = { push: vi.fn(), replace: vi.fn() };
  vi.stubGlobal("useRouter", () => router);
  const s = useTracker();

  mount({
    setup() {
      useExplorerHistory(s);
      return () => null;
    },
  });

  s.select(48274);
  await nextTick();
  expect(router.push).toHaveBeenCalledWith("/?sat=48274&view=Globe");

  // Hold the URL on the ISS until the router commits the paused selection.
  s.jump(Date.parse("2026-12-19T20:05:00Z"));
  await nextTick();
  const paused = "/?sat=48274&view=Globe&at=2026-12-19T20%3A05%3A00.000Z";
  expect(router.push).toHaveBeenLastCalledWith(paused);
  expect(router.replace).not.toHaveBeenCalled();

  history.replaceState(null, "", paused);
  s.realtime();
  await nextTick();
  expect(router.replace).toHaveBeenCalledWith("/?sat=48274&view=Globe");
});

it("recovers from lost contexts only once and cancels the recovery timer on exit", () => {
  vi.useFakeTimers();
  const s = useTracker();
  const canvas = document.createElement("canvas");
  const observer = observeContext(canvas, s);
  const lose = () => canvas.dispatchEvent(new Event("webglcontextlost", { cancelable: true }));
  const version = s.renderVersion;

  expect(lose()).toBe(false);
  expect(observer.lost).toBe(true);
  canvas.dispatchEvent(new Event("webglcontextrestored"));
  vi.advanceTimersByTime(4000);
  expect(s.renderVersion).toBe(version + 1);

  lose();
  vi.advanceTimersByTime(4000);
  expect(s.renderVersion).toBe(version + 2);

  lose();
  observer.dispose();
  vi.advanceTimersByTime(4000);
  expect(lose()).toBe(true);
  expect(s.notice).toBe("");
  expect(s.renderVersion).toBe(version + 2);
});

it("frees geometries, every material, and the WebGL renderer", () => {
  const scene = new T.Scene(),
    mesh = new T.Mesh(new T.BoxGeometry(), [new T.MeshBasicMaterial(), new T.MeshBasicMaterial()]);
  scene.add(mesh);
  const released = vi.fn();
  mesh.geometry.addEventListener("dispose", released);
  for (const material of mesh.material) material.addEventListener("dispose", released);
  const renderer = { dispose: vi.fn(), forceContextLoss: vi.fn() };
  disposeScene(scene, renderer as unknown as T.WebGLRenderer);
  expect(released).toHaveBeenCalledTimes(3);
  expect(renderer.dispose).toHaveBeenCalledOnce();
  expect(renderer.forceContextLoss).toHaveBeenCalledOnce();
  expect(scene.children).toEqual([]);
});

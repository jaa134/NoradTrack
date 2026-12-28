import { createPinia, setActivePinia } from "pinia";
import { ImageLoader, type WebGLRenderer } from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { earthTextures } from "../../app/rendering/earthTextures";
import { imageryFadeMs } from "../../app/rendering/terrain/fade";
import { useTracker } from "../../app/stores/tracker";

const renderer = {
  capabilities: { maxTextureSize: 4096, getMaxAnisotropy: () => 4 },
} as WebGLRenderer;

function image(width: number) {
  return { width } as HTMLImageElement;
}

describe("global imagery", () => {
  let assets: ReturnType<typeof earthTextures>;

  beforeEach(() => {
    setActivePinia(createPinia());
    vi.useFakeTimers();
  });

  afterEach(() => {
    assets.dispose();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  function start(style: "Earth" | "Atlas", webgl: WebGLRenderer | null = renderer, request = vi.fn()) {
    const tracker = useTracker();
    tracker.style = style;

    assets = earthTextures(
      tracker,
      webgl,
      request,
      1024,
      () => false,
      () => false,
    );

    return tracker;
  }

  it("blends the global day and night upgrades independently and stops drawing when finished", async () => {
    const night = Promise.withResolvers<HTMLImageElement>();

    vi.spyOn(ImageLoader.prototype, "loadAsync").mockImplementation(async (path) => {
      if (path.endsWith("lights-2048.webp")) return night.promise;
      return image(path.endsWith("-2048.webp") ? 2048 : 1024);
    });

    const request = vi.fn();
    start("Earth", renderer, request);
    await vi.runAllTimersAsync();
    assets.upgrade();
    await vi.runAllTimersAsync();

    const { day, night: lights, baseDay, baseNight, dayBlend, nightBlend } = assets.earth.uniforms;
    expect(day.value.width).toBe(2048);
    expect(lights.value).toBe(baseNight.value);
    expect(baseDay.value).toBe(assets.maps.earth);
    request.mockClear();
    assets.updateFades(0, false);
    expect(dayBlend.value).toBe(0);
    expect(nightBlend.value).toBe(1);
    expect(request).toHaveBeenCalledOnce();

    night.resolve(image(2048));
    await vi.runAllTimersAsync();
    assets.updateFades(imageryFadeMs / 2, false);
    expect(dayBlend.value).toBeCloseTo(0.5);
    expect(nightBlend.value).toBe(0);
    expect(lights.value.width).toBe(2048);
    expect(baseNight.value).toBe(assets.maps.night);

    assets.updateFades(imageryFadeMs, false);
    expect(dayBlend.value).toBe(1);
    expect(nightBlend.value).toBeCloseTo(0.5);
    request.mockClear();
    assets.updateFades(imageryFadeMs * 1.5, false);
    expect(nightBlend.value).toBe(1);
    expect(request).not.toHaveBeenCalled();
  });

  it("shows an upgrade immediately when the base image is still pending", async () => {
    const base = Promise.withResolvers<HTMLImageElement>();

    vi.spyOn(ImageLoader.prototype, "loadAsync").mockImplementation(async (path) => {
      if (path.endsWith("/earth-1024.webp")) return base.promise;
      return image(2048);
    });

    start("Earth");
    assets.upgrade();
    await vi.runAllTimersAsync();

    const { day, dayBlend } = assets.earth.uniforms;
    expect(day.value.width).toBe(2048);
    expect(dayBlend.value).toBe(1);

    base.resolve(image(1024));
    await vi.runAllTimersAsync();
    assets.updateFades(0, false);
    expect(day.value.width).toBe(2048);
    expect(dayBlend.value).toBe(1);
  });

  it("cancels world map fades on a quality reset and skips them with reduced motion", async () => {
    vi.spyOn(ImageLoader.prototype, "loadAsync").mockResolvedValue(image(1024));
    start("Earth");
    await vi.runAllTimersAsync();
    const { day, dayBlend, nightBlend } = assets.earth.uniforms;

    assets.upgrade();
    await vi.runAllTimersAsync();
    assets.updateFades(0, false);
    assets.resetTextures();
    expect(day.value).toBe(assets.maps.earth);
    expect(dayBlend.value).toBe(1);
    expect(nightBlend.value).toBe(1);

    assets.upgrade();
    await vi.runAllTimersAsync();
    assets.updateFades(1, true);
    expect(day.value).not.toBe(assets.maps.earth);
    expect(dayBlend.value).toBe(1);
    expect(nightBlend.value).toBe(1);
  });

  it("uses the color map in software without requesting WebGL imagery", async () => {
    const load = vi.spyOn(ImageLoader.prototype, "loadAsync").mockResolvedValue(image(1024));
    start("Atlas", null);
    assets.upgrade();
    await vi.runAllTimersAsync();

    expect(load).toHaveBeenCalledExactlyOnceWith("/textures/atlas-1024.webp");
    expect(assets.maps.atlas.width).toBe(1024);
  });

  it("retries the Atlas distance field and reuses a larger fallback for Ride", async () => {
    const load = vi.spyOn(ImageLoader.prototype, "loadAsync").mockImplementation(async (path) => {
      if (path.endsWith("world-1024.webp")) throw new Error("offline");
      return image(2048);
    });
    const tracker = start("Atlas");
    await vi.runAllTimersAsync();
    assets.upgrade();
    await vi.runAllTimersAsync();

    const atlasPaths = load.mock.calls.map(([url]) => url).filter((url) => url.includes("/atlas/"));

    expect(atlasPaths).toEqual([
      "/textures/atlas/world-1024.webp",
      "/textures/atlas/world-1024.webp",
      "/textures/atlas/world-2048.webp",
    ]);

    expect(assets.earth.uniforms.atlas.value.width).toBe(2048);
    expect(tracker.notice).toBeFalsy();
  });

  it("skips stale upgrades queued behind the world map and Moon", async () => {
    const load = vi.spyOn(ImageLoader.prototype, "loadAsync").mockResolvedValue(image(1024));
    start("Atlas");
    assets.upgrade();
    assets.resetTextures();
    await vi.runAllTimersAsync();

    expect(load).toHaveBeenCalledTimes(2);
    expect(assets.earth.uniforms.atlas.value).toBe(assets.maps.atlas);
  });

  it("ignores an old response when the requested quality changes mid-download", async () => {
    const load = vi.spyOn(ImageLoader.prototype, "loadAsync").mockResolvedValue(image(1024));
    start("Atlas");
    await vi.runAllTimersAsync();

    const pending = Promise.withResolvers<HTMLImageElement>();
    load.mockReturnValueOnce(pending.promise);
    assets.upgrade();
    assets.resetTextures();
    load.mockResolvedValue(image(2048));
    assets.upgrade();
    await vi.runAllTimersAsync();

    pending.resolve(image(4096));
    await vi.runAllTimersAsync();
    expect(assets.earth.uniforms.atlas.value.width).toBe(2048);
  });
});

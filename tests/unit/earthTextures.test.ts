import { createPinia, setActivePinia } from "pinia";
import { ImageLoader, type WebGLRenderer } from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { earthTextures } from "../../app/rendering/earthTextures";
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

  function atlas(webgl: WebGLRenderer | null = renderer) {
    const tracker = useTracker();
    tracker.style = "Atlas";

    assets = earthTextures(
      tracker,
      webgl,
      vi.fn(),
      1024,
      () => false,
      () => false,
    );

    return tracker;
  }

  it("uses the color map in software without requesting WebGL imagery", async () => {
    const load = vi.spyOn(ImageLoader.prototype, "loadAsync").mockResolvedValue(image(1024));
    atlas(null);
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
    const tracker = atlas();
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
    atlas();
    assets.upgrade();
    assets.resetTextures();
    await vi.runAllTimersAsync();

    expect(load).toHaveBeenCalledTimes(2);
    expect(assets.earth.uniforms.atlas.value).toBe(assets.maps.atlas);
  });

  it("ignores an old response when the requested quality changes mid-download", async () => {
    const load = vi.spyOn(ImageLoader.prototype, "loadAsync").mockResolvedValue(image(1024));
    atlas();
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

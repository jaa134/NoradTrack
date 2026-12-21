import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ImageLoader, PerspectiveCamera, Texture, TextureLoader } from "three";
import { terrainCache, visibleTiles } from "../../app/rendering/terrain";
import { archiveDay, cloudObservation } from "../../app/rendering/cloudData";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("local detail tiles", () => {
  const camera = new PerspectiveCamera(55, 2, 0.001, 50);
  const redraw = vi.fn();
  let tiles: ReturnType<typeof terrainCache>;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("window", { setTimeout });
    const ctx = { drawImage: vi.fn(), getImageData: () => ({ data: new Uint8ClampedArray([128, 0, 0, 255]) }) };
    vi.stubGlobal("document", { createElement: () => ({ getContext: () => ctx }) });
    camera.position.set(1.4, 0.06, -0.08);
    camera.lookAt(0, 0, 0);
    redraw.mockClear();
    tiles = terrainCache(redraw);
  });

  afterEach(() => tiles.dispose());

  it("waits for the camera to settle, limits concurrent requests and drops late tiles after zooming out", async () => {
    const pending: Array<() => void> = [];
    const load = vi.spyOn(ImageLoader.prototype, "loadAsync").mockImplementation(
      () =>
        new Promise((resolve) => {
          pending.push(() => resolve({} as HTMLImageElement));
        }),
    );
    tiles.update(camera, 4, 0, false);
    await vi.advanceTimersByTimeAsync(239);
    expect(load).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(load).toHaveBeenCalledTimes(2);
    pending[0]!();
    await vi.advanceTimersByTimeAsync(0);
    expect(load).toHaveBeenCalledTimes(3);
    expect(tiles.update(camera, 4, 240, true)).toMatch(/High detail/);
    expect(tiles.uniforms.tileIndex.value[0]!.x).toBe(visibleTiles(camera, 4)[0]);
    expect(redraw).toHaveBeenCalledOnce();
    camera.position.set(3, 0, 0);
    expect(tiles.update(camera, 0, 300, true)).toBe("");
    pending[1]!();
    pending[2]!();
    await vi.advanceTimersByTimeAsync(500);
    expect(redraw).toHaveBeenCalledOnce();
    expect(load).toHaveBeenCalledTimes(3);
    expect(tiles.uniforms.tileIndex.value.every((entry) => entry.x === -1)).toBe(true);
  });

  it("keeps the global map available without a request loop when local tiles fail", async () => {
    const load = vi.spyOn(ImageLoader.prototype, "loadAsync").mockRejectedValue(new Error("offline"));
    tiles.update(camera, 2, 0, true);
    await vi.advanceTimersByTimeAsync(500);
    expect(tiles.update(camera, 2, 500, true)).toMatch(/global map/);
    await vi.advanceTimersByTimeAsync(1000);
    expect(load).toHaveBeenCalledTimes(2);
  });
});

describe("optional cloud imagery", () => {
  const date = "2027-01-01";

  beforeEach(() => {
    vi.stubGlobal("location", { protocol: "https:" });
    vi.stubGlobal("document", { createElement: () => ({ getContext: () => ({}) }) });
  });

  it("uses the archived observation and releases an unexpected image", async () => {
    const close = vi.fn();

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("image")),
    );

    vi.stubGlobal("createImageBitmap", async () => ({ width: 12, height: 12, close }));
    vi.spyOn(TextureLoader.prototype, "loadAsync").mockResolvedValue(new Texture());
    const result = await cloudObservation(date, new AbortController().signal);
    expect(result).toMatchObject({ archived: true, date: archiveDay });
    expect(close).toHaveBeenCalledOnce();
  });

  it("cancels the outstanding request without loading the fallback when the layer is switched off", async () => {
    const fallback = vi.spyOn(TextureLoader.prototype, "loadAsync").mockResolvedValue(new Texture());

    vi.stubGlobal(
      "fetch",
      (_url: string, { signal }: { signal: AbortSignal }) =>
        new Promise((_, reject) => {
          signal.addEventListener("abort", () => reject(signal.reason));
        }),
    );

    const controller = new AbortController();
    const pending = cloudObservation(date, controller.signal);
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
    expect(fallback).not.toHaveBeenCalled();
  });
});

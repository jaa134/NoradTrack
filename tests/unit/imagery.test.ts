import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Texture, TextureLoader } from "three";
import { archiveDay, cloudObservation } from "../../app/rendering/cloudData";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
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

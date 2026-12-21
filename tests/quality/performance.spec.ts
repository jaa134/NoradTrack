import { expect, type Response } from "@playwright/test";
import { gzipSync } from "node:zlib";
import { controls, openTracker, test } from "../e2e/explorer";

const MiB = 1024 * 1024;

const limits = {
  desktop: { download: 2.8 * MiB, firstFrame: 6000, ready: 8000, forecast: 10000 },
  phone: { download: 2.3 * MiB, firstFrame: 10000, ready: 12000, forecast: 18000 },
  retainedHeap: 12 * MiB,
  retainedBuffers: 6 * MiB,
};

// Estimate the compressed cold load even when the local preview server sends raw bytes.
async function transferSize(response: Response) {
  const body = await response.body();
  const type = response.headers()["content-type"] ?? "";
  return /text|javascript|json|svg|csv/.test(type) ? gzipSync(body).byteLength : body.byteLength;
}

for (const device of ["desktop", "phone"] as const) {
  test(device + " cold load and completed forecast", async ({ page }, info) => {
    const budget = limits[device];

    if (device === "phone") {
      await page.setViewportSize({ width: 390, height: 844 });
      const client = await page.context().newCDPSession(page);
      await client.send("Emulation.setCPUThrottlingRate", { rate: 4 });
    }

    // The catalog is rendered as a single indexed point cloud, including reserved slots for unavailable positions.
    await page.addInitScript(() => {
      const gl = WebGL2RenderingContext.prototype;
      const draw = gl.drawElements;

      gl.drawElements = function (mode, count, type, offset) {
        draw.call(this, mode, count, type, offset);
        if (
          mode === this.POINTS &&
          count > 1000 &&
          count * 3 * Float32Array.BYTES_PER_ELEMENT === window.lastFrame?.bytes
        )
          window.firstDrawMs ??= performance.now();
      };
    });

    const resources: Response[] = [];

    const record = (r: Response) => {
      if (r.ok() && r.url().startsWith("http")) resources.push(r);
    };

    page.on("response", record);
    await openTracker(page);
    await expect(page.locator(".summary .object-text")).toContainText("ISS");
    await expect(page.locator("canvas.surface")).toBeVisible();
    await page.waitForFunction(() => window.firstDrawMs, undefined, { timeout: budget.ready });
    const timing = await page.evaluate(() => ({ firstFrame: window.firstFrameMs, ready: window.firstDrawMs }));
    await page.waitForLoadState("networkidle");
    page.off("response", record);
    expect(resources.some((r) => r.url().endsWith("/data/active.csv"))).toBe(true);
    const download = (await Promise.all(resources.map(transferSize))).reduce((sum, bytes) => sum + bytes, 0);
    const { observe, tap } = controls(page);
    await observe();
    const start = await page.evaluate(() => performance.now());
    await tap("Tonight");
    await expect(page.locator(".sky-pick")).toBeVisible({ timeout: budget.forecast });
    await expect(page.locator(".drawer-body [role=status]")).toHaveCount(0, { timeout: budget.forecast });
    const forecast = (await page.evaluate(() => performance.now())) - start;

    await info.attach("performance.json", {
      contentType: "application/json",
      body: JSON.stringify({ ...timing, forecast, download, budget }),
    });

    expect(download).toBeLessThan(budget.download);
    expect(timing.firstFrame).toBeLessThan(budget.firstFrame);
    expect(timing.ready).toBeLessThan(budget.ready);
    expect(forecast).toBeLessThan(budget.forecast);
  });
}

declare global {
  interface Window {
    firstDrawMs?: number;
    contexts: { opened: number; lost: number };
  }
}

test("view switches release WebGL contexts, maps, workers and memory", async ({ page }, info) => {
  // Count actual context events. Do not keep the canvases alive from the test.
  await page.addInitScript(() => {
    window.contexts = { opened: 0, lost: 0 };
    const seen = new WeakSet<HTMLCanvasElement>();

    HTMLCanvasElement.prototype.getContext = new Proxy(HTMLCanvasElement.prototype.getContext, {
      apply(target, canvas: HTMLCanvasElement, args) {
        const result = Reflect.apply(target, canvas, args);

        if (args[0] === "webgl2" && result && !seen.has(canvas)) {
          seen.add(canvas);
          window.contexts.opened++;
          canvas.addEventListener("webglcontextlost", () => window.contexts.lost++, { once: true });
        }

        return result;
      },
    });
  });

  const client = await page.context().newCDPSession(page);

  const memory = async () => {
    await client.send("HeapProfiler.collectGarbage");
    const { usedSize, backingStorageSize } = await client.send("Runtime.getHeapUsage");
    return { heap: usedSize, buffers: backingStorageSize, workers: page.workers().length };
  };

  await openTracker(page);
  const { tap, observe } = controls(page);
  await observe();

  const cycle = async () => {
    await tap("Globe");
    await expect(page.locator("canvas.surface")).toBeVisible();
    await page.waitForFunction(() => window.contexts.opened > window.contexts.lost);
    await tap("Map");
    await expect(page.locator(".ol-viewport")).toHaveCount(1);
    await page.waitForFunction(() => window.contexts.opened === window.contexts.lost);
    await tap("Radar");
    await expect(page.getByRole("img", { name: /satellites above the horizon/ })).toBeVisible();
    await tap("Sky");
    await expect(page.locator(".sky-surface")).toHaveCount(1);
    await expect(page.locator(".ol-viewport")).toHaveCount(0);
    await page.waitForFunction(() => window.lastFrame?.count === 1);
  };

  await cycle();
  const before = await memory();
  for (let i = 0; i < 4; i++) await cycle();
  const after = await memory();
  const contexts = await page.evaluate(() => window.contexts);

  await info.attach("cleanup.json", {
    contentType: "application/json",
    body: JSON.stringify({ before, after, contexts }),
  });

  expect(contexts.opened).toBeGreaterThanOrEqual(5);
  expect(contexts.lost).toBe(contexts.opened);
  expect(after.workers).toBe(before.workers);
  expect(after.workers).toBeLessThanOrEqual(2);
  expect(after.heap - before.heap).toBeLessThan(limits.retainedHeap);
  expect(after.buffers - before.buffers).toBeLessThan(limits.retainedBuffers);
});

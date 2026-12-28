import { expect, type Page, type Response } from "@playwright/test";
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
    expect(resources.some((r) => r.url().includes("/textures/surface/"))).toBe(false);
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

function monitorTileUploads(page: Page) {
  return page.locator("canvas.surface").evaluateHandle((canvas: HTMLCanvasElement) => {
    const gl = canvas.getContext("webgl2")!;
    const uploads = { maxDepth: 0 };

    // The depth argument counts texture layers. A full empty array upload
    // can cost nearly 50 MiB before the first ultrawide tile arrives.
    gl.texSubImage3D = new Proxy(gl.texSubImage3D, {
      apply(upload, context, args) {
        if (args[0] === gl.TEXTURE_2D_ARRAY) {
          const depth = args[7];
          uploads.maxDepth = Math.max(uploads.maxDepth, depth);
        }

        return Reflect.apply(upload, context, args);
      },
    });

    return uploads;
  });
}

for (const screen of [
  { name: "laptop", width: 1380, height: 820, budget: 9, upgradeAtFit: false },
  { name: "ultrawide", width: 2560, height: 1080, budget: 16, upgradeAtFit: true },
]) {
  test(`${screen.name} Globe upgrades the map before loading local tiles`, async ({ page }) => {
    await page.setViewportSize({ width: screen.width, height: screen.height });
    const textures: string[] = [];
    const localTiles = () => textures.filter((url) => url.includes("/textures/surface/"));

    page.on("response", (response) => {
      if (response.ok() && response.url().includes("/textures/")) textures.push(response.url());
    });

    await openTracker(page, "?view=Globe&at=2026-12-19T06:10:00.000Z");
    await controls(page).tap("Fit Earth");
    await page.waitForLoadState("networkidle");
    expect(localTiles()).toHaveLength(0);

    if (!screen.upgradeAtFit) {
      expect(textures.some((url) => url.endsWith("-4096.webp"))).toBe(false);
      await page.keyboard.press("Equal");
    }

    await expect.poll(() => textures.some((url) => url.endsWith("/earth-4096.webp"))).toBe(true);
    await page.waitForLoadState("networkidle");
    expect(localTiles()).toHaveLength(0);

    const uploads = await monitorTileUploads(page);
    await page.keyboard.press("Equal");
    await expect.poll(() => localTiles().length).toBeGreaterThan(0);
    await page.waitForLoadState("networkidle");
    expect(localTiles().length).toBeLessThanOrEqual(screen.budget);
    await expect.poll(() => uploads.jsonValue()).toEqual({ maxDepth: 1 });
  });
}

test("Map keeps global imagery visible when detailed tiles are unavailable", async ({ page }) => {
  const requests: string[] = [];

  await page.route("**/textures/surface/**", (route) => {
    requests.push(route.request().url());
    return route.fulfill({ status: 404, body: "" });
  });

  await openTracker(page, "?view=Map");
  const { tap } = controls(page);
  await tap("Fit Earth");
  await tap("Light");
  for (let i = 0; i < 4; i++) await page.keyboard.press("Equal");
  expect(requests).toHaveLength(0);

  const globalImage = page.waitForResponse((r) => r.url().endsWith("/earth-4096.webp") && r.ok());
  await tap("Satellite");
  await globalImage;
  await expect.poll(() => requests.length).toBeGreaterThan(0);
  await page.waitForLoadState("networkidle");

  const centerOpacity = () =>
    page
      .locator(".ol-viewport canvas")
      .first()
      .evaluate((canvas: HTMLCanvasElement) => {
        const ctx = canvas.getContext("2d")!;
        return ctx.getImageData(canvas.width / 2, canvas.height / 2, 1, 1).data[3];
      });

  await expect.poll(centerOpacity).toBe(255);
  expect(new Set(requests).size).toBe(requests.length);
});

test("Globe and Ride repaint the canvas in the same frame as every resize", async ({ page }) => {
  await page.setViewportSize({ width: 960, height: 640 });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await openTracker(page, "?view=Globe&sat=25544&at=2026-12-19T10:57:20.000Z");
  const { tap } = controls(page);
  const canvas = page.locator("canvas.surface");
  const height = () => canvas.evaluate((element: HTMLCanvasElement) => element.height);
  const globeHeight = await canvas.evaluate((element) => element.clientHeight);
  await expect.poll(height).toBe(globeHeight);

  const monitor = await canvas.evaluateHandle((element: HTMLCanvasElement) => {
    const gl = element.getContext("webgl2")!;
    const draw = gl.drawElements;
    const counts = { painted: 0, blank: 0 };

    // Setting either dimension clears the canvas. Draws consume the pending
    // mutations, so any delivered to the observer left a blank surface.
    const observer = new MutationObserver(() => counts.blank++);
    observer.observe(element, { attributeFilter: ["width", "height"] });

    gl.drawElements = function (...args) {
      draw.apply(this, args);
      if (observer.takeRecords().length) counts.painted++;
    };

    return counts;
  });

  await tap("Ride");
  await page.setViewportSize({ width: 960, height: 720 });
  await expect.poll(height).toBe(720);
  await tap("Globe");
  await page.setViewportSize({ width: 960, height: 640 });
  await expect.poll(height).toBe(globeHeight);

  const counts = await monitor.jsonValue();
  expect(counts.painted).toBeGreaterThanOrEqual(2);
  expect(counts.blank).toBe(0);
});

test("phone Ride limits local image requests and avoids 4K textures", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const textures: string[] = [];
  const localTiles = () => textures.filter((url) => url.includes("/textures/surface/"));
  const errors: string[] = [];

  page.on("response", (response) => {
    if (response.url().includes("/textures/")) {
      textures.push(response.url());
      if (!response.ok()) errors.push(response.url());
    }
  });

  page.on("console", (message) => {
    if (message.type() === "error" && /shader|webgl/i.test(message.text())) errors.push(message.text());
  });

  // Let Chase finish loading over Los Angeles before measuring the change in coverage.
  await openTracker(page, "?view=Ride&sat=25544&at=2026-12-19T10:57:20.000Z");
  await expect.poll(() => localTiles().some((url) => url.endsWith("/surface/344.webp"))).toBe(true);
  await page.waitForLoadState("networkidle");
  const chase = localTiles();
  expect(chase.length).toBeLessThanOrEqual(4);

  // Down should reuse the shared tiles and fetch only the missing coastal tile.
  await controls(page).tap("Down");
  await expect.poll(() => localTiles().length).toBeGreaterThan(chase.length);
  await page.waitForLoadState("networkidle");
  expect(localTiles().slice(chase.length)).toEqual([expect.stringMatching(/\/surface\/343\.webp$/)]);
  expect(textures.some((url) => url.endsWith("-4096.webp"))).toBe(false);
  expect(errors).toEqual([]);
});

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

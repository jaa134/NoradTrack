import { expect } from "@playwright/test";
import { offline, openTracker, test } from "./explorer";

test("a corrupt update and a failed reload preserve the last validated catalog", async ({ page }) => {
  test.skip(offline, "The single-file preview embeds its own catalog");
  await openTracker(page);
  const url = "**/data/active.csv";
  await page.waitForFunction(async () => !!(await caches.match("/data/active.csv")));
  const count = await page.evaluate(() => window.lastFrame!.count);
  expect(count).toBeGreaterThan(1000);
  await page.route(url, (route) => route.fulfill({ body: "OBJECT_NAME," + "x".repeat(5000) }));
  await openTracker(page);
  const retry = page.getByRole("button", { name: "Using saved orbits · Retry" });
  await expect(retry).toBeVisible();
  expect(await page.evaluate(() => window.lastFrame?.count)).toBe(count);
  await page.unroute(url);
  await page.route(url, (route) => route.abort("failed"));
  await retry.click();
  await expect(retry).toBeVisible();
  await openTracker(page);
  await expect(retry).toBeVisible();
  expect(await page.evaluate(() => window.lastFrame?.count)).toBe(count);
  await page.unroute(url);
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect(retry).toBeHidden();
  await expect(page.locator(".summary")).toContainText("NORAD 25544");
});

test("a crashed position worker restarts from memory without a download", async ({ page }) => {
  await page.addInitScript(() => {
    const Base = window.Worker;
    const workers: Worker[] = [];

    window.addEventListener(
      "simulate-crash",
      () => {
        const worker = workers[0]!;
        worker.terminate();
        delete window.lastFrame;
        worker.dispatchEvent(new Event("error"));
      },
      { once: true },
    );

    window.Worker = class extends Base {
      constructor(...args: ConstructorParameters<typeof Worker>) {
        super(...args);
        workers.push(this);
      }
    };
  });

  await openTracker(page);
  const requests: string[] = [];

  page.on("request", (request) => {
    if (request.url().endsWith("/data/active.csv")) requests.push(request.url());
  });

  const nextWorker = page.waitForEvent("worker");
  await page.evaluate(() => window.dispatchEvent(new Event("simulate-crash")));
  await nextWorker;
  await page.waitForFunction(() => (window.lastFrame?.count ?? 0) > 1000 && window.lastFrame?.detail);
  expect(requests).toHaveLength(0);
  await expect(page.locator(".indicators .warning")).toHaveCount(0);
});

test("the globe remounts after WebGL context loss", async ({ page }) => {
  await openTracker(page);
  const canvas = page.locator("canvas.surface");
  const previous = await canvas.elementHandle();
  const lost = await canvas.evaluate((node) => {
    const gl = (node as HTMLCanvasElement).getContext("webgl2");
    const ext = gl?.getExtension("WEBGL_lose_context");
    if (!ext) return false;
    ext.loseContext();
    setTimeout(() => ext.restoreContext(), 200);
    return true;
  });
  test.skip(!lost, "WebGL context loss simulation unavailable");
  await expect.poll(() => previous!.evaluate((node) => node.isConnected)).toBe(false);
  await expect(canvas).toBeVisible();
  await expect(page.locator(".summary")).toContainText("NORAD 25544");
});

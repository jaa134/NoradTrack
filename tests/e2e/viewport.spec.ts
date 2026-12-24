import { expect, type Page } from "@playwright/test";
import { controls, openTracker, pausedOrbit, test } from "./explorer";

const laptop = { width: 1366, height: 768 };
const portrait = { width: 390, height: 844 };
const landscape = { width: 844, height: 390 };

async function expectFullScreen(page: Page, selector: string) {
  const viewport = page.viewportSize()!;
  await expect.poll(() => page.locator(selector).boundingBox()).toEqual({ x: 0, y: 0, ...viewport });
}

async function expectMapCoverage(page: Page) {
  await expectFullScreen(page, ".ol-viewport");
  await expectFullScreen(page, "canvas.overlay");

  // A full-size map can still have empty bands outside the projected world.
  const imagery = page.locator(".ol-viewport canvas").first();

  await expect
    .poll(() =>
      imagery.evaluate((canvas: HTMLCanvasElement) => {
        const ctx = canvas.getContext("2d")!;
        const opaque = (x: number, y: number) => ctx.getImageData(x, y, 1, 1).data[3] === 255;
        const right = canvas.width - 3;
        const bottom = canvas.height - 3;
        return opaque(2, 2) && opaque(right, 2) && opaque(2, bottom) && opaque(right, bottom);
      }),
    )
    .toBe(true);
}

async function expectFittedMap(page: Page) {
  // The fitted world has a 2:1 aspect ratio. Measure painted pixels, since
  // the canvas fills the screen even when the map has empty margins.
  const imagery = page.locator(".ol-viewport canvas").first();
  const { width, height } = page.viewportSize()!;
  const fittedHeight = Math.min(width / 2, height);

  const paintedHeight = () =>
    imagery.evaluate((canvas: HTMLCanvasElement) => {
      const ctx = canvas.getContext("2d")!;
      const { data } = ctx.getImageData(Math.floor(canvas.width / 2), 0, 1, canvas.height);
      let rows = 0;

      for (let i = 3; i < data.length; i += 4) {
        if (data[i]! >= 128) rows++;
      }

      return (rows * innerHeight) / canvas.height;
    });

  await expect.poll(async () => Math.abs((await paintedHeight()) - fittedHeight)).toBeLessThanOrEqual(1);
}

async function openMap(page: Page, url = pausedOrbit(25544, "Map")) {
  await openTracker(page, url);
  await expectMapCoverage(page);
}

async function checkMapSizes(page: Page, sizes: [number, number][]) {
  const { reachable } = controls(page);

  for (const [width, height] of sizes) {
    await page.setViewportSize({ width, height });
    await expectMapCoverage(page);
    await reachable(".map-options button, .immersive");
  }
}

test("Globe and Map fill tablet and desktop windows as the sidebar and controls change", async ({ page }) => {
  const { tap } = controls(page);
  await page.setViewportSize(laptop);
  await openTracker(page, pausedOrbit(25544, "Globe"));
  await expectFullScreen(page, "canvas.surface");
  await tap("Collapse sidebar");
  await expectFullScreen(page, "canvas.surface");
  await tap("Expand sidebar");
  await tap("Map");
  await expectMapCoverage(page);
  await tap("Collapse sidebar");
  await expectMapCoverage(page);
  await tap("Expand sidebar");

  await checkMapSizes(page, [
    [1920, 1080],
    [2560, 1080],
    [1051, 900],
    [831, 571],
    [1024, 768],
  ]);

  await tap("Hide controls");
  await expectMapCoverage(page);
  await tap("Show controls");

  // Enlarging a manually positioned map must keep the edges filled too.
  await page.mouse.move(600, 350);
  await page.mouse.down();
  await page.mouse.move(520, 400, { steps: 8 });
  await page.mouse.up();
  await page.setViewportSize({ width: 1920, height: 1080 });
  await expectMapCoverage(page);
  await tap("Globe");
  await expectFullScreen(page, "canvas.surface");
  await page.setViewportSize({ width: 1024, height: 768 });
  await expectFullScreen(page, "canvas.surface");
});

test("Globe and Map extend behind phone controls in portrait and landscape", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 664 });
  const { tap, mobile } = controls(page);
  await openTracker(page, pausedOrbit(25544, "Globe"));
  await expectFullScreen(page, "canvas.surface");

  // Pick the rendered marker, which is offset from the physical screen center.
  const marker = page.locator(".marker.tracked i");
  await expect(marker).toBeVisible();
  const box = (await marker.boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  if (mobile) await page.touchscreen.tap(x, y);
  else await page.mouse.click(x, y);
  await expect(page.getByRole("heading", { name: "Satellite", exact: true })).toBeVisible();
  await tap("Close panel");

  await tap("Hide controls");
  await expectFullScreen(page, "canvas.surface");
  await expect(marker).toBeHidden();
  await tap("Show controls");
  await expect.poll(async () => (await marker.boundingBox())?.y).toBeCloseTo(box.y, 0);

  await tap("Map");

  await checkMapSizes(page, [
    [390, 664],
    [844, 390],
    [320, 568],
    [390, 844],
  ]);

  await tap("Satellite");
  await tap("Zoom in");
  await tap("Fit Earth");
  await tap("Globe");
  await expectFullScreen(page, "canvas.surface");
  await page.setViewportSize(landscape);
  await expectFullScreen(page, "canvas.surface");
});

test("returning after a resize refits Globe and keeps Map filled", async ({ page }) => {
  const { tap } = controls(page);
  await page.setViewportSize(portrait);
  await openTracker(page, pausedOrbit(25544, "Globe"));

  const marker = page.locator(".marker.tracked i");
  await expect(marker).toBeVisible();
  const original = (await marker.boundingBox())!;

  // Rotate once on Globe and back while Map owns the viewport.
  await page.setViewportSize(landscape);
  await expect.poll(async () => (await marker.boundingBox())?.x).toBeGreaterThan(300);
  await tap("Map");
  await expectMapCoverage(page);
  await page.setViewportSize(portrait);
  await expectMapCoverage(page);
  await tap("Globe");
  await expect.poll(async () => (await marker.boundingBox())?.x).toBeCloseTo(original.x, 0);
  await expect.poll(async () => (await marker.boundingBox())?.y).toBeCloseTo(original.y, 0);

  // The camera handed off by a phone must still fill a larger window.
  await tap("Zoom in");
  await page.setViewportSize({ width: 1920, height: 1080 });
  await tap("Map");
  await expectMapCoverage(page);
});

test("double-click zoom survives hiding the controls and reopening Map", async ({ page }) => {
  const { button, tap } = controls(page);
  await page.setViewportSize(laptop);
  await openMap(page);

  // Zoom south of the ISS until its marker is above the visible map.
  const recenter = button("Center selected satellite");
  await expect(recenter).toHaveCount(0);
  await page.mouse.dblclick(683, 540);
  await page.clock.setFixedTime(new Date("2026-12-19T20:05:01Z"));
  await expect(recenter).toBeVisible();

  await tap("Hide controls");
  await expectMapCoverage(page);
  await tap("Show controls");
  await tap("Globe");
  await expectFullScreen(page, "canvas.surface");
  await tap("Map");
  await expectMapCoverage(page);
  await expect(recenter).toBeVisible();
  await tap("Fit Earth");
  await expect(recenter).toHaveCount(0);
});

test("the laptop globe stays centered as the sidebar toggles", async ({ page }) => {
  await page.setViewportSize(laptop);
  await openTracker(page, pausedOrbit(25544, "Globe"));
  const { tap, button } = controls(page);
  const marker = page.locator(".marker.tracked i");
  await expect(marker).toBeVisible();
  const original = (await marker.boundingBox())!;

  // Wait for ResizeObserver and the next camera paint before comparing
  // the marker. A paused satellite should stay in the same position.
  for (const [action, next] of [
    ["Collapse sidebar", "Expand sidebar"],
    ["Expand sidebar", "Collapse sidebar"],
  ] as const) {
    await tap(action);
    await expect(button(next)).toBeVisible();

    await page.evaluate(async () => {
      const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      await frame();
      await frame();
    });

    expect(await marker.boundingBox()).toEqual(original);
  }
});

test("an ISS pin at the date line stays in view", async ({ page }) => {
  await page.setViewportSize(laptop);
  await openMap(page, "?view=Map&sat=25544&at=2026-12-20T04:52:04.000Z");
  await expect(page.locator(".summary")).toContainText("km/s");
  await expect(controls(page).button("Center selected satellite")).toHaveCount(0);
});

test("Fit Earth preserves the whole world during rotation and when reopening Map", async ({ page }) => {
  const { tap } = controls(page);
  await page.setViewportSize(portrait);
  await openMap(page);

  await tap("Fit Earth");
  await expectFittedMap(page);

  for (const size of [landscape, portrait, landscape]) {
    await page.setViewportSize(size);
    await expectFittedMap(page);
  }

  await tap("Globe");
  await expectFullScreen(page, "canvas.surface");
  await page.setViewportSize(portrait);
  await tap("Map");
  await expectFittedMap(page);
});

test("Map finishes a zoom across sidebar changes and a switch to Globe", async ({ page }) => {
  const { tap, button } = controls(page);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.setViewportSize(laptop);
  await openMap(page);

  // At this time one zoom step moves the ISS just beyond the top edge.
  // Hold the map animation partway through each step until the layout changes.
  const recenter = button("Center selected satellite");
  await expect(recenter).toHaveCount(0);
  await tap("Zoom in");
  await page.clock.setFixedTime(new Date("2026-12-19T20:05:00.050Z"));
  await tap("Collapse sidebar");
  await expect(button("Expand sidebar")).toBeVisible();
  await page.clock.setFixedTime(new Date("2026-12-19T20:05:01Z"));
  await expect(recenter).toBeVisible();

  await tap("Zoom out");
  await page.clock.setFixedTime(new Date("2026-12-19T20:05:01.050Z"));
  await tap("Globe");
  await expectFullScreen(page, "canvas.surface");
  await page.clock.setFixedTime(new Date("2026-12-19T20:05:02Z"));
  await tap("Map");
  await expectMapCoverage(page);
  await expect(page.locator(".summary")).toContainText("km/s");
  await expect(recenter).toHaveCount(0);
});

test("a catalog warning leaves the ISS tappable on a small landscape map", async ({ page }) => {
  const { mobile, reachable } = controls(page);
  await page.setViewportSize({ width: 568, height: 320 });
  await page.clock.setFixedTime(new Date("2026-12-24T20:05:00Z"));
  await openMap(page);
  await expect(page.locator(".indicators .warning")).toBeVisible();
  await reachable(".map-options button, .indicators .warning");

  // This orbit places the ISS directly under the basemap controls.
  if (mobile) await page.touchscreen.tap(284, 134);
  else await page.mouse.click(284, 134);
  await expect(page.getByRole("heading", { name: "Satellite", exact: true })).toBeVisible();
});

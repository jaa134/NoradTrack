import { expect, type Locator, type Page } from "@playwright/test";
import { controls, openTracker, test } from "./explorer";
import { pinchOut, touchDrag } from "./touch";

// Read the selected satellite at its painted position, including the radar's canvas translation.
async function trackMarker(page: Page) {
  await page.addInitScript(() => {
    const proto = CanvasRenderingContext2D.prototype;
    const arc = proto.arc;

    proto.arc = function (x, y, radius, ...rest) {
      if (
        (radius === 10 && this.canvas.matches('.sky-surface[aria-label^="Sky chart"]')) ||
        (radius === 4.4 && this.canvas.matches(".radar-scope canvas"))
      ) {
        const pixel = this.getTransform().transformPoint({ x, y });
        this.canvas.dataset.markerX = String((pixel.x * this.canvas.clientWidth) / this.canvas.width);
        this.canvas.dataset.markerY = String((pixel.y * this.canvas.clientHeight) / this.canvas.height);
      }

      arc.call(this, x, y, radius, ...rest);
    };
  });
}

async function marker(canvas: Locator) {
  return canvas.evaluate((el: HTMLCanvasElement) => {
    const box = el.getBoundingClientRect();
    return { x: box.x + Number(el.dataset.markerX), y: box.y + Number(el.dataset.markerY) };
  });
}

async function expectFullPlot(page: Page, canvas: Locator) {
  await expect.poll(() => canvas.boundingBox()).toEqual({ x: 0, y: 0, ...page.viewportSize() });
  await expect(page.getByRole("button", { name: /^Zoom (in|out)$/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /rotate/i })).toHaveCount(0);
}

// With the low northern pass centered at 2×, the rings reach the bottom edge.
// Checking the actual canvas catches clipping even when its layout fills the window.
async function expectPaintBehindTimeline(canvas: Locator) {
  await expect
    .poll(() =>
      canvas.evaluate(
        (el: HTMLCanvasElement) =>
          el.getContext("2d")!.getImageData(Math.floor(el.width / 2), el.height - 2, 1, 1).data[3],
      ),
    )
    .toBe(255);
}

async function readyForGestures(page: Page, canvas: Locator) {
  await expect(canvas).toHaveAttribute("data-marker-y", /.+/);
  // Vue ignores bubbled events timestamped at listener creation. Advance the
  // fixed browser clock after mounting, while leaving the pass itself paused.
  await page.clock.setFixedTime(new Date("2026-12-19T20:05:01Z"));
}

async function pinchToZoom(page: Page, center: { x: number; y: number }) {
  const reset = page.locator(".plot-reset");
  await expect(reset).toBeHidden();

  await pinchOut(page, center, 30);

  await expect(reset).toHaveText("2×");
  expect(await page.evaluate(() => window.visualViewport?.scale)).toBe(1);
}

async function drag(page: Page, from: { x: number; y: number }, dx: number) {
  if (controls(page).mobile) {
    await touchDrag(page, from, { x: from.x + dx, y: from.y });
  } else {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + dx, from.y, { steps: 4 });
    await page.mouse.up();
  }
}

// WebKit has no Playwright pinch API. Replay the touches Safari sends when
// pointer moves are unavailable and record which defaults the canvas cancels.
function replayPinch(canvas: Locator, center: { x: number; y: number }, from: number, to: number) {
  return canvas.evaluate(
    (element, { x, y, start, end }) => {
      function send(type: string, ...offsets: number[]) {
        const targetTouches = offsets.map((dx) => ({ clientX: x + dx, clientY: y }));
        const event = Object.assign(new Event(type, { bubbles: true, cancelable: true }), { targetTouches });
        element.dispatchEvent(event);
        return event.defaultPrevented;
      }

      const single = send("touchstart", -start);
      const second = send("touchstart", -start, start);
      const gesture = send("gesturestart");
      const change = send("gesturechange");
      const move = send("touchmove", -end, end);
      send("touchend", -end);
      send("touchend");
      return { single, second, gesture, change, move };
    },
    { ...center, start: from, end: to },
  );
}

test("Sky Chart and Radar handle a pinch without pointer moves and prevent page zoom", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 745 });
  await trackMarker(page);
  await openTracker(page);
  const { tap, observe, button } = controls(page);
  await observe();
  await page.locator(".opportunity-action").click();

  const claimed = { single: false, second: true, gesture: true, change: true, move: true };
  const reset = button("Reset zoom");

  for (const mode of ["Chart", "Radar"]) {
    await tap(mode);
    const canvas = page.locator(mode === "Chart" ? ".sky-surface" : ".radar-scope canvas");
    await readyForGestures(page, canvas);

    // This northern pass is near the rim. Zoom just below the marker so it
    // stays on the canvas instead of becoming an offscreen arrow.
    const original = await marker(canvas);
    const center = { x: original.x, y: original.y + 40 };

    expect(await replayPinch(canvas, center, 28, 56)).toEqual(claimed);
    await expect(reset).toHaveText("2×");
    await expect.poll(async () => (await marker(canvas)).y).toBeCloseTo(original.y - 40, 0);

    expect(await replayPinch(canvas, center, 56, 28)).toEqual(claimed);
    await expect(reset).toBeHidden();
    await expect.poll(() => marker(canvas)).toEqual(original);
    await expect(page.locator(".drawer")).toHaveCount(0);
  }
});

test("pass chart zoom centers the satellite, pans and resets without disturbing Horizon", async ({ page }) => {
  await trackMarker(page);
  await openTracker(page);
  const { tap, observe, button, mobile, reachable, viewport } = controls(page);
  await observe();
  await page.locator(".opportunity-action").click();
  await tap("Chart");

  const canvas = page.locator(".sky-surface");
  const reset = button("Reset zoom");
  await readyForGestures(page, canvas);
  await expectFullPlot(page, canvas);
  const original = await marker(canvas);
  const tabs = page.locator(".ride-controls");
  await expect(tabs.getByRole("button")).toHaveText(["Horizon", "Chart", "Finder"]);
  const tabBounds = await tabs.boundingBox();

  await expect(page.locator(".plot-tool")).toHaveCount(0);
  await canvas.press("ArrowLeft");

  if (mobile) {
    await pinchToZoom(page, original);
  } else {
    await canvas.press("Equal");
    await expect(reset).toHaveText("2×");
    await expect.poll(async () => (await marker(canvas)).y).toBeGreaterThan(original.y + 60);
    await canvas.press("Equal");
    await expect(reset).toHaveText("4×");
    await canvas.press("Minus");
    await expect(reset).toHaveText("2×");
  }

  await expect(reset).toBeVisible();
  expect(await tabs.boundingBox()).toEqual(tabBounds);
  const zoomed = await marker(canvas);
  await drag(page, zoomed, 42);
  await expect.poll(async () => (await marker(canvas)).x).toBeCloseTo(zoomed.x + 42, 0);
  await tap("Reset zoom");
  await expect(reset).toBeHidden();
  await expect.poll(() => marker(canvas)).toEqual(original);

  await canvas.press("Equal");
  await expect.poll(async () => (await marker(canvas)).y).toBeGreaterThan(original.y + 60);
  await expectPaintBehindTimeline(canvas);
  const center = await marker(canvas);
  await canvas.press("ArrowRight");
  await expect.poll(async () => (await marker(canvas)).x).toBeCloseTo(center.x - 36, 0);

  if (mobile) {
    for (const size of [
      { width: 320, height: 568 },
      { width: 375, height: 667 },
      { width: 491, height: 320 },
      { width: 568, height: 320 },
      { width: 844, height: 390 },
      { width: 768, height: 1024 },
      { width: 1180, height: 820 },
    ]) {
      await page.setViewportSize(size);
      await expectFullPlot(page, canvas);
      await reachable(".ride-controls button, .plot-reset, .pass-back, .pass-range .ticks button");
    }
  } else {
    await page.setViewportSize({ width: 1024, height: 768 });
    await expectFullPlot(page, canvas);
    await page.setViewportSize(viewport);
    await expect(reset).toBeVisible();
  }

  await canvas.press("Home");
  await expect(reset).toBeHidden();
  await tap("Horizon");
  const follow = button("Follow satellite");
  await expect(follow).toHaveAttribute("aria-pressed", "true");
  await expect(reset).toHaveCount(0);
  await canvas.press("ArrowRight");
  await expect(follow).toHaveAttribute("aria-pressed", "false");
  await tap("Follow satellite");
  await expect(follow).toHaveAttribute("aria-pressed", "true");
  await tap("Chart");
  await expect(follow).toHaveCount(0);
  await expect(reset).toBeHidden();
});

test("Radar centers the location hover and keeps its live heading on one line", async ({ page }) => {
  await page.setViewportSize({ width: 1051, height: 820 });
  await page.clock.setFixedTime(new Date("2026-12-25T21:05:13Z"));
  await openTracker(page, "?view=Radar&sat=25544");
  const { tap } = controls(page);
  const place = page.locator(".radar-place");
  const heading = page.locator(".radar-heading");

  for (const longitude of ["81.818", "179.999"]) {
    if (await place.isVisible()) await place.click();
    await page.getByLabel("Latitude").fill("41.478");
    await page.getByLabel("Longitude").fill("-" + longitude);
    await tap("Set coordinates");
    await expect(place).toContainText(`41.478° N · ${longitude}° W`);
    await place.hover();
    const metrics = await place.evaluate((button) => {
      const bounds = button.getBoundingClientRect();
      const icon = button.querySelector("svg")!.getBoundingClientRect();
      const text = document.createRange();

      text.selectNodeContents(
        [...button.childNodes].find((node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim())!,
      );

      return {
        top: icon.top - bounds.top,
        bottom: bounds.bottom - icon.bottom,
        radius: parseFloat(getComputedStyle(button).borderTopLeftRadius),
        lines: text.getClientRects().length,
        clipped: button.scrollWidth > button.clientWidth,
      };
    });

    expect(metrics.top).toBeCloseTo(metrics.bottom, 0);
    expect(metrics.radius).toBeGreaterThan(0);
    expect(metrics.lines).toBe(1);
    expect(metrics.clipped).toBe(false);
    await expect(heading).toHaveText("Upcoming sightings");
    const lines = await heading.evaluate(
      (el) => el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight),
    );
    expect(lines).toBeCloseTo(1, 1);
  }
});

test("Radar keeps the zoom level while filtering and offers a way out of an empty favorites list", async ({ page }) => {
  await openTracker(page);
  const { observe, tap, button } = controls(page);
  await observe();
  await tap("Radar");
  await expect(page.locator(".radar-pass:visible").first()).toBeVisible();
  const canvas = page.locator(".radar-scope canvas");
  await expect(canvas).toHaveAccessibleName(/^[1-9]\d* satellites/);
  await canvas.press("Equal");
  const reset = button("Reset zoom");
  await expect(reset).toHaveText("2×");

  const filters = page.locator(".radar-filter");
  await filters.getByRole("button", { name: /^Possible/ }).click();
  const count = await filters.locator("[aria-pressed=true] span").innerText();
  await expect(canvas).toHaveAccessibleName(new RegExp("^" + count + " satellites"));
  await filters.getByRole("button", { name: "Favorites" }).click();
  await expect(canvas).toHaveAccessibleName(/^0 satellites/);
  await expect(page.locator(".radar-heading")).toHaveText("No matching passes");
  await expect(reset).toHaveText("2×");
  await tap("See all passes");
  await expect(page.locator(".planner")).toBeVisible();
  await expect(reset).toBeHidden();
  await tap("Close panel");
  await expect(reset).toHaveText("2×");
  await tap("Reset zoom");
  await expect(reset).toBeHidden();
});

test("landscape Radar keeps the next sighting readable beside warnings and zoom controls", async ({ page }) => {
  const time = "2026-12-25T21:05:13.000Z";
  await page.clock.setFixedTime(new Date(time));
  await openTracker(page, `?view=Globe&sat=25544&at=${time}`);
  const { observe, tap, reachable } = controls(page);
  await observe();
  await tap("Radar");

  const pass = page.locator(".radar-pass:visible").first();
  await expect(pass).toBeVisible();
  await expect(page.locator(".indicators .warning")).toBeVisible();
  await page.locator(".radar-scope canvas").press("Equal");
  await expect(page.locator(".plot-reset")).toBeVisible();

  for (const size of [
    { width: 491, height: 320 },
    { width: 568, height: 320 },
    { width: 667, height: 375 },
    { width: 844, height: 390 },
  ]) {
    await page.setViewportSize(size);
    await reachable(".radar-filter button, .indicators .warning, .radar-pass:visible, .plot-reset");

    const rows = page.locator(".radar-heading, .radar-pass:visible > *");
    await expect(rows).toHaveCount(4);
    const lines = await rows.evaluateAll((elements) =>
      elements.map((el) => {
        const { top, bottom } = el.getBoundingClientRect();
        return {
          top,
          bottom,
          clipped: el.scrollWidth > el.clientWidth,
          height: parseFloat(getComputedStyle(el).lineHeight),
        };
      }),
    );

    for (const [i, line] of lines.entries()) {
      expect(line.clipped).toBe(false);
      expect(line.bottom - line.top).toBeLessThanOrEqual(line.height + 1);
      if (i) expect(line.top - lines[i - 1]!.bottom).toBeGreaterThanOrEqual(3);
    }
  }

  const name = await pass.locator("span").innerText();
  await pass.click();
  await expect(page.locator(".pass-guide")).toContainText(name);
});

test("Radar zoom and drag preserve tap selection at the painted position", async ({ page }) => {
  await trackMarker(page);
  await openTracker(page);
  const { tap, observe, button, mobile, reachable } = controls(page);
  await observe();
  await page.locator(".opportunity-action").click();
  await expect(page.locator(".pass-guide")).toBeVisible();
  await tap("Radar");
  const radar = page.locator(".radar-scope canvas");
  const reset = button("Reset zoom");
  await readyForGestures(page, radar);
  await expectFullPlot(page, radar);
  await expect(page.locator(".plot-tool")).toHaveCount(0);
  const initial = await marker(radar);
  await radar.press("ArrowRight");
  const box = (await page.locator(".radar-scope").boundingBox())!;
  const center = { x: box.x + box.width / 2, y: box.y + box.height / 2 };

  if (mobile) {
    await pinchToZoom(page, center);
  } else {
    await page.mouse.move(center.x, center.y);
    await page.mouse.wheel(0, -350);
  }

  await expect(reset).toHaveText("2×");
  await expect(page.locator(".radar-filter button")).toHaveCount(3);
  await expect(reset).toBeVisible();
  await expect(page.locator(".drawer")).toHaveCount(0);
  await tap("Reset zoom");
  await expect(reset).toBeHidden();

  await radar.press("Equal");
  await expect.poll(async () => (await marker(radar)).y).toBeCloseTo(center.y, 0);
  await expectPaintBehindTimeline(radar);
  await drag(page, center, 52);
  await expect.poll(async () => (await marker(radar)).x).toBeCloseTo(center.x + 52, 0);
  await expect(page.locator(".drawer")).toHaveCount(0);
  await reachable(".radar-filter button");

  const moved = await marker(radar);
  if (mobile) await page.touchscreen.tap(moved.x, moved.y);
  else await page.mouse.click(moved.x, moved.y);
  await expect(page.locator(".drawer")).toContainText("ISS");
  await tap("Close panel");
  await radar.press("Home");
  await expect.poll(() => marker(radar)).toEqual(initial);

  await radar.press("Equal");

  for (const size of [
    { width: 320, height: 568 },
    { width: 491, height: 320 },
    { width: 568, height: 320 },
    { width: 844, height: 390 },
    { width: 768, height: 1024 },
    { width: 1024, height: 768 },
    { width: 1440, height: 900 },
  ]) {
    await page.setViewportSize(size);
    await expectFullPlot(page, radar);
    await reachable(".radar-filter button, .plot-reset, .radar-strip button:visible");
  }
});

import { expect } from "@playwright/test";
import { controls, openTracker, test } from "./explorer";

test.beforeEach(async ({ page }) => {
  await openTracker(page);
});

test("timeline dates, keyboard focus and compact layouts", async ({ page }) => {
  const { button, tap, capture, reachable, mobile } = controls(page);
  await expect(page.locator(".summary")).toContainText("NORAD 25544");
  await capture("globe");
  await button("Expand timeline").press("Enter");
  const dates = page.locator(".day-buttons button");
  await expect(dates).toHaveCount(8);
  await expect(dates.first()).toBeFocused();
  await reachable(".day-buttons button, .time-actions button");
  await dates.nth(1).click();
  await expect(dates.nth(1)).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".timestamp")).toContainText("Dec 20");
  await page.keyboard.press("Escape");
  await expect(button("Expand timeline")).toBeFocused();
  await tap("Go live");
  await button("Find a satellite").press("Enter");
  await expect(page.getByLabel("Satellite search")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(button("Find a satellite")).toBeFocused();
  await page.keyboard.press("l");
  await expect(page.getByRole("heading", { name: "Layers & settings" })).toBeVisible();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Space");
  await expect(button("Play")).toBeVisible();
  await tap("Go live");
  await tap("Expand timeline");
  await tap("Play a day · 60s");
  await expect(page.locator(".time-extra")).toHaveCount(0);
  await expect(page.getByLabel("Playback speed")).toHaveValue("1440");
  await tap("Go live");

  if (mobile) {
    await page.setViewportSize({ width: 320, height: 660 });
    await expect(button("All satellites")).toBeVisible();
    await expect(button("Tonight")).toBeVisible();
    await reachable(".actions .chip, .actions .search, .head-tools .icon");
    await capture("narrow");
    await page.setViewportSize({ width: 820, height: 390 });
    await capture("landscape");
    const client = await page.context().newCDPSession(page);

    for (const [left, right] of [
      [47, 0],
      [0, 47],
      [47, 47],
    ] as const) {
      await client.send("Emulation.setSafeAreaInsetsOverride", { insets: { top: 0, bottom: 21, left, right } });
      await reachable(".actions .search, .actions .chip, nav button, .tools button, .immersive");
      const rects = await page
        .locator(".actions, .head-tools, .tools, .summary, .immersive, footer")
        .evaluateAll((elements) => elements.map((element) => element.getBoundingClientRect().toJSON()));

      for (const rect of rects) {
        expect(rect.left).toBeGreaterThanOrEqual(left);
        expect(rect.right).toBeLessThanOrEqual(820 - right);
        expect(rect.bottom).toBeLessThanOrEqual(390 - 21);
      }
    }
  }
});

test("search, save, clear in Ride and restore favorites on reload", async ({ page }) => {
  const { button, tap, capture, reachable, mobile } = controls(page);
  await tap("Find a satellite");
  const search = page.getByRole("searchbox");
  await search.fill("no such spacecraft");
  await expect(page.getByText("No matching satellites.")).toBeVisible();
  await search.fill("tiangong");
  await expect(page.locator(".result").first()).toContainText("NORAD 48274");
  await search.fill("48274");
  await search.press("Enter");
  await expect(page.locator(".summary")).toContainText("NORAD 48274");
  await tap("Ride");
  await page.waitForFunction(() => window.lastFrame?.count === 1 && window.lastFrame.detail);
  await capture("ride");

  if (!mobile) {
    await page.setViewportSize({ width: 1051, height: 600 });
    await tap("Expand timeline");
    await reachable(".actions button, .summary button, .day-buttons button");
    await tap("Layer settings");
    await expect(page.locator(".time-extra")).toHaveCount(0);
    await tap("Close panel");
  }

  await tap("Toggle favorite");
  await expect(button("Toggle favorite")).toHaveAttribute("aria-pressed", "true");
  await tap("Clear selection");
  await expect(button("Globe")).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".summary")).toHaveCount(0);
  await page.waitForFunction(() => (window.lastFrame?.count ?? 0) > 1000);
  await page.reload();
  await tap("All satellites");
  await tap("Favorites");
  await tap("Find a satellite");
  await expect(page.locator(".result").first()).toContainText("NORAD 48274");
  await expect(page.locator(".result").first().getByRole("button").last()).toHaveAttribute("aria-pressed", "true");
});

test("layer settings and map controls remain usable with an alert", async ({ page }) => {
  const { button, tap, capture, reachable, mobile } = controls(page);
  await tap("Layer settings");
  await capture("layers");
  // Headless Firefox can use the 2D globe. Exercise the toggle for the actual
  // renderer and verify that unsupported controls stay hidden.
  const webgl = await page
    .locator("canvas.surface")
    .evaluate((canvas: HTMLCanvasElement) => !!canvas.getContext("webgl2"));
  const overlays = button("Orbital overlays");
  if (!webgl) await expect(overlays).toHaveCount(0);
  const section = webgl ? overlays : page.getByRole("button", { name: /^Earth Surface/ });
  await section.click();
  const toggle = page.getByLabel(webgl ? "Velocity vector" : "Illustrative clouds");
  const checked = !(await toggle.isChecked());
  await toggle.setChecked(checked);
  await capture(webgl ? "orbit" : "earth");
  await tap("Close panel");
  await tap("Layer settings");
  await expect(section).toHaveAttribute("aria-expanded", "true");
  await expect(toggle).toBeChecked({ checked });
  await tap("Close panel");
  await tap("Map");
  await expect(page.locator(".ol-viewport")).toBeVisible();
  await capture("map");
  await page.clock.setFixedTime(new Date("2026-12-24T20:05:00Z"));
  await expect(page.locator(".indicators .warning")).toBeVisible();

  if (mobile) {
    const client = await page.context().newCDPSession(page);
    await client.send("Emulation.setSafeAreaInsetsOverride", { insets: { top: 59, bottom: 34, left: 0, right: 0 } });
    await tap("Globe");
    await reachable(".actions .chip, .head-tools button, .indicators .warning");
    await tap("Ride");
    await reachable(".ride-controls button, .indicators .warning");
    await tap("Map");
  }

  await reachable(".map-options button, .indicators .warning");
  await tap("Light");
  await tap("Dark");
  await page.locator(".indicators .warning").click();
  await expect(page.getByRole("heading", { name: "About NoradTrack" })).toBeVisible();
});

test("switching Radar and Map replaces the active frame and map viewport", async ({ page }) => {
  const { tap, capture, observe } = controls(page);
  await observe();

  for (let i = 0; i < (Number(process.env.CYCLES) || 3); i++) {
    await tap("Radar");
    await expect(page.getByRole("img", { name: /^[1-9][\d,]* satellites above the horizon/ })).toBeVisible();
    if (!i) await capture("radar");
    await tap("Map");
    await page.waitForFunction(() => window.lastFrame?.velocity && !window.lastFrame.radar);
    await expect(page.locator(".ol-viewport")).toHaveCount(1);
  }
});

import { expect, type Page } from "@playwright/test";
import { offline, test } from "./explorer";

test.skip(offline, "Startup checks control the hosted scripts and catalog");

async function holdRequests(page: Page, pattern: string) {
  const gate = Promise.withResolvers<undefined>();

  await page.route(pattern, async (route) => {
    await gate.promise;
    await route.continue();
  });

  return () => gate.resolve(undefined);
}

test("the intro protects the linked view until the catalog loads", async ({ page }) => {
  const releaseScripts = await holdRequests(page, "**/_nuxt/*.js");
  const releaseCatalog = await holdRequests(page, "**/data/active.csv");
  const explorer = page.locator("main");
  const intro = page.locator(".intro");
  const trails = intro.locator(".intro-trails");
  const movingLights = () => trails.evaluate((svg) => svg.getAnimations({ subtree: true }).length);

  try {
    await page.goto("?view=Map&sat=none", { waitUntil: "commit" });
    await expect(intro).toContainText("Starting satellite explorer");
    await expect(intro).toHaveRole("status");
    await expect(explorer).toHaveCount(0);

    releaseScripts();
    await expect(intro).toContainText("Loading orbit catalog");
    await expect(explorer).toHaveJSProperty("inert", true);
    await expect(intro.locator(".intro-heading")).toBeInViewport({ ratio: 1 });
    await expect(intro.locator(".intro-status")).toBeInViewport({ ratio: 1 });
    expect(await movingLights()).toBe(0);

    await page.emulateMedia({ reducedMotion: "no-preference" });
    await expect.poll(movingLights).toBe(2);

    // Window shortcuts must not pause playback or switch to Sky behind the intro.
    await page.keyboard.press("Space");
    await page.keyboard.press("4");
  } finally {
    releaseScripts();
    releaseCatalog();
  }

  await page.waitForFunction(() => window.lastFrame?.count);
  await expect(intro).toHaveCount(0);
  await expect(explorer).toHaveJSProperty("inert", false);
  await expect(page.getByRole("button", { name: "Map", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: "Pause", exact: true })).toBeVisible();
  await expect(page.locator(".summary")).toHaveCount(0);
});

test("a direct Sky link gives the location panel focus after the intro", async ({ page }) => {
  await page.goto("?view=Sky");
  await expect(page.getByRole("button", { name: "Close panel" })).toBeFocused();
  await expect(page.locator(".intro")).toHaveCount(0);
});

test("a failed startup exposes Retry and the intro stays gone during recovery", async ({ page }) => {
  await page.route("**/data/active.csv", (route) => route.abort(), { times: 1 });
  await page.goto("?view=Map");

  const retry = page.getByRole("button", { name: "Could not load the satellite catalog. Retry" });
  await expect(retry).toBeVisible();
  await expect(page.locator(".intro")).toHaveCount(0);
  await retry.click();
  await expect(page.locator(".summary")).toContainText("NORAD 25544");
  await expect(page.locator(".intro")).toHaveCount(0);
});

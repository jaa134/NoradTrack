import { expect } from "@playwright/test";
import { controls, offline, openTracker, pausedOrbit, test } from "./explorer";

test.skip(offline, "Address bar updates require the hosted site");

declare global {
  interface Window {
    firstExplorerTab?: string;
  }
}

test("the linked tab is selected on the first render and on refresh", async ({ page }) => {
  // A normal locator assertion can miss Globe appearing for a single render.
  await page.addInitScript(() => {
    const observer = new MutationObserver(() => {
      const active = document.querySelector('nav[aria-label="Viewpoint"] button[aria-pressed="true"]');
      if (!active) return;

      window.firstExplorerTab = active.textContent?.trim();
      observer.disconnect();
    });

    observer.observe(document, { childList: true, subtree: true });
  });

  const firstTab = () => page.evaluate(() => window.firstExplorerTab);
  await openTracker(page, "?view=Map&sat=48274");
  expect(await firstTab()).toBe("Map");

  await page.reload();
  await expect.poll(firstTab).toBe("Map");
  await expect(page.locator(".summary")).toContainText("NORAD 48274");
});

test("the address bar restores views, selections and cleared tracking through history", async ({ page }) => {
  const { tap, button } = controls(page);
  const summary = page.locator(".summary");
  const search = page.getByRole("searchbox");

  async function expectSelection(view: string, satellite: string) {
    await expect(page).toHaveURL(
      (url) => url.searchParams.get("view") === view && url.searchParams.get("sat") === satellite,
    );

    await expect(button(view)).toHaveAttribute("aria-pressed", "true");

    if (satellite === "none") await expect(summary).toHaveCount(0);
    else await expect(summary).toContainText("NORAD " + satellite);
  }

  await openTracker(page);
  await expectSelection("Globe", "25544");

  await tap("Map");
  await expectSelection("Map", "25544");

  await tap("Find a satellite");
  await search.fill("48274");
  await search.press("Enter");
  await expectSelection("Map", "48274");

  await page.goBack();
  await expectSelection("Map", "25544");
  await page.goBack();
  await expectSelection("Globe", "25544");

  await page.goForward();
  await expectSelection("Map", "25544");
  await page.goForward();
  await expectSelection("Map", "48274");

  // Clearing Ride returns to Globe. One Back must restore both fields.
  await tap("Ride");
  await expectSelection("Ride", "48274");
  await tap("Clear selection");
  await expectSelection("Globe", "none");

  await page.reload();
  await expectSelection("Globe", "none");
  await page.goBack();
  await expectSelection("Ride", "48274");
});

test("timeline previews replace the current address and Go live removes the time", async ({ page }) => {
  const { tap, button } = controls(page);
  const slider = page.getByRole("slider", { name: "Time relative to now in minutes" });

  await openTracker(page);
  await tap("Map");
  await tap("Pause");
  await expect(page).toHaveURL((url) => url.searchParams.get("at") === "2026-12-19T20:05:00.000Z");

  await tap("Expand timeline");
  await slider.press("ArrowLeft");
  await slider.press("ArrowLeft");
  await expect(page).toHaveURL((url) => url.searchParams.get("at") === "2026-12-19T20:03:00.000Z");

  await page.reload();
  await expect(button("Play")).toBeVisible();
  await expect(page.locator(".timestamp").getByText("Paused")).toBeVisible();
  await tap("Go live");
  await expect(page).toHaveURL((url) => !url.searchParams.has("at"));

  await page.goBack();
  await expect(button("Globe")).toHaveAttribute("aria-pressed", "true");
});

test("pausing while Map opens preserves the previous Globe entry", async ({ page }) => {
  await openTracker(page);
  const { button } = controls(page);
  await expect(page).toHaveURL((url) => url.searchParams.get("view") === "Globe");

  // Let Vue handle the tab change, then pause before the router commits it.
  await button("Map").evaluate(async (map: HTMLButtonElement) => {
    map.click();
    await Promise.resolve();
    document.querySelector<HTMLButtonElement>('footer button[aria-label="Pause"]')!.click();
  });

  await expect(page).toHaveURL((url) => url.searchParams.get("view") === "Map" && url.searchParams.has("at"));
  await page.goBack();
  await expect(button("Globe")).toHaveAttribute("aria-pressed", "true");
  await expect(button("Pause")).toBeVisible();
});

test("a missing satellite is corrected without adding history or losing the rest of the URL", async ({ page }) => {
  await openTracker(page, "?view=Map&sat=48274");
  const previousUrl = page.url();

  await openTracker(page, "?view=Map&sat=999999998&source=guide#demo");

  await expect(page).toHaveURL((url) => {
    const params = url.searchParams;
    return params.get("sat") === "25544" && params.get("source") === "guide" && url.hash === "#demo";
  });

  await expect(page.locator(".summary")).toContainText("NORAD 25544");
  await page.goBack();
  await expect(page).toHaveURL(previousUrl);
});

test.describe("responsive timeline", () => {
  test.use({ viewport: { width: 320, height: 640 }, timezoneId: "Asia/Kathmandu" });

  test("a long time zone stays clear of playback controls when paused", async ({ page }) => {
    await openTracker(page, "?at=2026-12-20T05:40:40.000Z");
    const clock = page.locator(".timestamp small");
    await expect(clock.getByText("Paused")).toBeVisible();
    await expect(clock).toContainText("Dec 20");
    const bounds = (await clock.boundingBox())!;
    const play = (await controls(page).button("Play").boundingBox())!;
    expect(bounds.x + bounds.width).toBeLessThan(play.x);
  });

  test("live and pass timelines separate the speed selector from the slider", async ({ page }) => {
    await openTracker(page);
    const { observe, reachable } = controls(page);
    await observe();

    async function checkSpacing() {
      for (const size of [
        { width: 491, height: 320 },
        { width: 568, height: 320 },
        { width: 844, height: 390 },
        { width: 831, height: 571 },
        { width: 1360, height: 860 },
      ]) {
        await page.setViewportSize(size);
        await reachable("footer .live, .timestamp, .playback select, .scrub input");

        const gaps = await page.locator("footer").evaluate((footer) => {
          const box = (selector: string) => footer.querySelector(selector)!.getBoundingClientRect();
          return [
            box(".timestamp").left - box(".live").right,
            box(".playback").left - box(".timestamp").right,
            box(".scrub input").left - box(".playback select").right,
          ];
        });

        expect(Math.min(...gaps)).toBeGreaterThanOrEqual(12);
        expect(Math.max(...gaps) - Math.min(...gaps)).toBeLessThan(1);
      }
    }

    await checkSpacing();
    await page.locator(".opportunity-action").click();
    await expect(page.locator(".pass-range")).toBeVisible();
    await checkSpacing();
  });

  test("the day and week scales leave space for Now in landscape", async ({ page }) => {
    await page.setViewportSize({ width: 491, height: 320 });
    await openTracker(page, pausedOrbit(25544, "Map"));
    const { reachable, tap } = controls(page);

    async function checkLabels() {
      await reachable(".scrub .ticks button");
      const labels = await page.locator(".scrub .ticks > :visible").evaluateAll((elements) =>
        elements.map((el) => {
          // Text can overflow a flex item even when the boxes do not overlap.
          const range = document.createRange();
          range.selectNodeContents(el);
          const { left, right } = range.getBoundingClientRect();
          return { left, right };
        }),
      );

      for (let i = 1; i < labels.length; i++) {
        expect(labels[i]!.left - labels[i - 1]!.right).toBeGreaterThanOrEqual(4);
      }
    }

    for (const width of [491, 520, 568, 667]) {
      await page.setViewportSize({ width, height: 320 });
      await checkLabels();
      await tap("Expand timeline");
      await checkLabels();
      await page.keyboard.press("Escape");
    }
  });
});

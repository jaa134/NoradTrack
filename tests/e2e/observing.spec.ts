import { expect, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { controls, offline, openTracker, test } from "./explorer";

async function waitForTonightForecast(page: Page) {
  const panel = page.getByRole("complementary", { name: "Passes" });

  // Partial results can still move the mobile panel and its controls.
  await expect(panel.locator(".sky-pick")).toBeVisible();
  await expect(panel.getByRole("status")).toHaveCount(0);
  return panel;
}

test("reject invalid coordinates and omit the observation point from shared links and storage", async ({ page }) => {
  test.skip(offline, "Sharing requires an HTTP origin");
  await openTracker(page);
  const { tap } = controls(page);
  await tap("Sky");
  await page.getByLabel("Latitude").fill("91");
  await page.getByLabel("Longitude").fill("-105");
  await tap("Set coordinates");
  await expect(page.getByRole("status")).toContainText("Use latitude");
  await page.getByLabel("Latitude").fill("39.75");
  await page.getByLabel("Elevation in metres").fill("1609");
  await tap("Set coordinates");
  await tap("Pause");

  await page.evaluate(() => {
    Object.defineProperty(navigator, "share", { value: undefined });

    Object.defineProperty(navigator, "clipboard", {
      value: {
        writeText: async () => {
          throw new Error("Clipboard unavailable");
        },
      },
    });
  });

  await page.locator(".summary .quick").click();
  await tap("Share");
  const link = new URL(await page.locator(".drawer-body p").first().innerText());
  expect(Object.fromEntries(link.searchParams)).toEqual({ sat: "25544", view: "Sky", at: "2026-12-19T20:05:00.000Z" });
  await openTracker(page, link.href);
  await expect(page.getByRole("heading", { name: "Observation point" })).toBeVisible();
  await expect(page.getByLabel("Latitude")).toHaveValue("");
  await expect(page.getByLabel("Longitude")).toHaveValue("");
  await expect(page.getByLabel("Elevation in metres")).toHaveValue("");
  await expect(page.locator("main")).toHaveAttribute("data-mode", "Sky");
  await tap("Close panel");
  await expect(page.getByRole("button", { name: "Go live", exact: true })).toBeVisible();
});

test("Tonight exports a reminder, previews a sighting and restores the weekly filters", async ({ page }) => {
  await openTracker(page);
  const { mobile, viewport, tap, observe, capture, reachable } = controls(page);
  await observe();
  await tap("Tonight");
  await waitForTonightForecast(page);
  await capture("tonight");
  const file = page.waitForEvent("download");
  await tap("Save calendar reminder");
  const download = await file;
  expect(download.suggestedFilename()).toMatch(/^NoradTrack-\d+\.ics$/);
  const reminder = await readFile(await download.path(), "utf8");
  expect(reminder).toContain("TRIGGER:-PT10M");
  expect(reminder).toMatch(/DTSTART:\d{8}T\d{6}Z/);
  const endReason = (await page.locator(".sky-pick small").last().innerText()).split(" · ")[0]!;
  await tap("Preview");
  await expect(page.locator(".pass-guide")).toBeVisible();
  await expect(page.locator(".pass-range .ticks button").nth(1)).toHaveAttribute("aria-pressed", "true");
  await capture("preview");
  if (mobile) await tap("Layer settings");
  await tap("Hide controls");
  await expect(page.locator(".pass-guide")).toBeHidden();
  await tap("Show controls");

  if (mobile) {
    await page.setViewportSize({ width: 320, height: 660 });
    await capture("narrow-pass");

    for (const viewport of [
      { width: 320, height: 568 },
      { width: 491, height: 320 },
      { width: 568, height: 320 },
      { width: 820, height: 390 },
    ]) {
      await page.setViewportSize(viewport);
      await reachable(".pass-range input, .pass-range .ticks button, .pass-back");
      const metrics = await page.locator(".pass-range").evaluate((range) => {
        const buttons = [...range.querySelectorAll("button")].map((el) => el.getBoundingClientRect());
        return {
          target: Math.min(...buttons.map((b) => Math.min(b.width, b.height))),
          gap: buttons[0]!.top - range.querySelector("input")!.getBoundingClientRect().bottom,
        };
      });
      expect(metrics.target).toBeGreaterThanOrEqual(44);
      expect(metrics.gap).toBeGreaterThanOrEqual(4);
    }

    await capture("landscape-pass");
  } else {
    await page.setViewportSize({ width: 890, height: 620 });
    await reachable(".pass-back, .ride-controls button");
  }

  await page.setViewportSize(viewport);
  await page.locator(".pass-range .ticks button").last().click();
  await expect(page.locator(".pass-guide small")).toHaveText(endReason);
  await tap("Back to forecasts");
  await waitForTonightForecast(page);
  await tap("7 days");
  await page.getByLabel("Minimum elevation").selectOption("20");
  await expect(page.locator(".drawer-body [role=status]")).toHaveCount(0);
  const forecastDay = page.getByLabel("Forecast day");
  await forecastDay.selectOption({ index: 3 });
  const day = await forecastDay.inputValue();
  const visible = page.getByLabel("Possible sightings only");
  await visible.uncheck();
  await page.locator(".forecast-entry .pass").last().click();
  await expect(page.locator(".pass-guide")).toBeVisible();
  await tap("Back to forecasts");
  await expect(forecastDay).toHaveValue(day);
  await expect(visible).not.toBeChecked();
  await expect(page.getByLabel("Minimum elevation")).toHaveValue("20");
  await expect.poll(() => page.locator(".drawer-body").evaluate((e) => e.scrollTop)).toBeGreaterThan(0);
});

test("Sky keeps the location and satellite prompts padded and usable", async ({ page }) => {
  const { button, mobile, tap } = controls(page);
  if (mobile) await page.setViewportSize({ width: 320, height: 568 });
  await openTracker(page, "?view=Sky&sat=25544");
  await tap("Close panel");

  async function openPrompt(name: string) {
    const prompt = button(name);
    await expect(prompt).toBeInViewport({ ratio: 1 });
    if (!mobile) await prompt.hover();

    const padding = await prompt.evaluate((element) => {
      const style = getComputedStyle(element);
      return Math.min(parseFloat(style.paddingLeft), parseFloat(style.paddingRight));
    });
    expect(padding).toBeGreaterThanOrEqual(8);
    await tap(name);
  }

  await openPrompt("Choose an observation point");
  await page.getByLabel("Latitude").fill("39.75");
  await page.getByLabel("Longitude").fill("-105");
  await tap("Set coordinates");
  await tap("Clear selection");
  await openPrompt("Select a satellite");
  await expect(page.getByLabel("Satellite search")).toBeVisible();
});

test("the opening selection leads directly to its next Sky preview", async ({ page }) => {
  await openTracker(page);
  const { mobile, tap, observe, capture, reachable } = controls(page);
  await expect(page.locator(".marker.tracked")).toBeInViewport();
  if (mobile) await page.setViewportSize({ width: 320, height: 660 });
  await observe();
  const card = page.locator(".summary.opportunity");
  await expect(card.locator(".object-text")).toHaveText("ISS");
  await expect(card.locator(".up-next")).toContainText("Next sighting in");
  await expect(card.locator(".opportunity-action")).toHaveText(/\d\d:\d\d · [A-Z]+ · \d+° peak\s*Preview/);
  await reachable(".summary button");
  await capture("sky-sighting");

  if (mobile) {
    await page.setViewportSize({ width: 568, height: 320 });
    await expect(card.locator(".up-next")).toBeVisible();
    await reachable(".summary .quick, .opportunity-action");
    await page.setViewportSize({ width: 320, height: 660 });
  }

  await card.locator(".opportunity-action").click();
  await expect(page.locator(".pass-guide")).toContainText("ISS");
  await expect(page.locator(".pass-range [aria-pressed=true]")).toHaveCount(1);

  if (mobile) {
    await page.setViewportSize({ width: 390, height: 844 });
    // Record the position at which the canvas actually paints its compass while paused.
    const sky = page.locator(".sky-surface");

    await sky.evaluate((canvas: HTMLCanvasElement) => {
      const context = canvas.getContext("2d")!;

      context.fillText = new Proxy(context.fillText, {
        apply(draw, ctx, args) {
          if (["N", "NE", "E", "SE", "S", "SW", "W", "NW"].includes(args[0])) canvas.dataset.compassY = String(args[2]);
          return Reflect.apply(draw, ctx, args);
        },
      });
    });

    const client = await page.context().newCDPSession(page);
    await client.send("Emulation.setSafeAreaInsetsOverride", { insets: { top: 47, bottom: 34, left: 0, right: 0 } });
    const guide = (await page.locator(".pass-guide").boundingBox())!;

    await expect
      .poll(async () => Number(await sky.getAttribute("data-compass-y")) || Infinity)
      .toBeLessThanOrEqual(guide.y - 16);

    await tap("Back to forecasts");
    const forecasts = await waitForTonightForecast(page);
    const toolbar = (await page.locator(".head-tools").boundingBox())!;
    const panel = (await forecasts.boundingBox())!;
    expect(panel.y - toolbar.y - toolbar.height).toBeGreaterThanOrEqual(12);

    await tap("Close panel");
    await expect(forecasts).toBeHidden();
  }

  await tap("Go live");
  await expect(card.locator(".opportunity-action")).toBeVisible();
});

test("Tonight shows a one-decimal magnitude for each ranked sighting and explains the scale", async ({ page }) => {
  await openTracker(page);
  const { tap, observe, mobile } = controls(page);
  await observe();
  await tap("Tonight");
  if (mobile) await page.setViewportSize({ width: 320, height: 640 });

  const estimates = page.locator(".planner .pass small");
  await expect(estimates.first()).toBeVisible();
  await expect(page.locator(".planner [role=status]")).toHaveCount(0);
  const labels = await estimates.allInnerTexts();
  expect(labels.length).toBeGreaterThan(1);
  for (const label of labels) expect(label).toMatch(/(Bright|Moderate|Faint) · est\. mag -?\d+\.\d$/);
  expect(new Set(labels.map((label) => label.split(" ").at(-1))).size).toBeGreaterThan(1);

  const help = page.locator(".planner details");
  await help.getByText("What counts as a sighting?").click();
  await expect(help.getByText("Magnitude (mag)", { exact: true })).toBeVisible();
  await expect(help).toContainText("Lower numbers mean brighter objects");

  await tap("Next 24 hours");
  const rows = page.locator(".forecast-entry");
  await expect(rows.first()).toBeVisible();
  const summaries = await rows.locator(".pass small:last-child").allInnerTexts();
  expect(summaries.length).toBeGreaterThan(0);
  for (const summary of summaries) expect(summary).toMatch(/(Bright|Moderate|Faint) · est\. mag -?\d+\.\d · /);

  await page.getByLabel("Possible sightings only").uncheck();
  const excluded = rows.filter({ hasText: "Outside viewing filters" });
  await expect(excluded.first()).toBeVisible();
  await expect(excluded.filter({ hasText: "est. mag" })).toHaveCount(0);
});

test("crowded Tonight markers offer a separate 44px target for each sighting", async ({ page }) => {
  await openTracker(page);
  const { tap, observe } = controls(page);
  await observe();
  await tap("Tonight");
  const forecasts = await waitForTonightForecast(page);
  const pick = forecasts.locator(".sky-pick > strong");
  await expect(pick).toBeVisible();
  const group = page.locator(".night-axis [aria-expanded]").first();
  await group.click();
  await expect(group).toHaveAttribute("aria-expanded", "true");
  const option = page.locator(".night-choices button[aria-pressed=false]").first();
  const name = await option.locator("span").first().innerText();
  expect((await option.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await option.click();
  await expect(pick).toHaveText(name);
  await expect(group).toHaveAttribute("aria-expanded", "false");
  await expect(group).toHaveAttribute("aria-pressed", "true");
});

test("Sky offers a weekly search for the selected satellite when it will stay below the horizon", async ({ page }) => {
  await openTracker(page);
  const { tap } = controls(page);
  await tap("Sky");
  await page.getByLabel("Latitude").fill("89");
  await page.getByLabel("Longitude").fill("0");
  await tap("Set coordinates");
  const action = page.locator(".opportunity-action");
  await expect(action).toContainText("None in 24 hours");
  await action.click();
  await expect(page.getByRole("button", { name: "7 days", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByLabel("Only ISS")).toBeChecked();
  await expect(page.getByLabel("Possible sightings only")).toBeChecked();
});

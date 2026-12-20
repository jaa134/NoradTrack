import { expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { controls, offline, openTracker, test } from "./explorer";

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
  await expect(page.locator(".sky-pick")).toBeVisible();
  await expect(page.locator(".drawer-body [role=status]")).toHaveCount(0);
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
  await tap("Hide controls");
  await expect(page.locator(".pass-guide")).toBeHidden();
  await tap("Show controls");
  if (mobile) {
    await page.setViewportSize({ width: 320, height: 660 });
    await capture("narrow-pass");
    await page.setViewportSize({ width: 820, height: 390 });
    await capture("landscape-pass");
  } else {
    await page.setViewportSize({ width: 890, height: 620 });
    await reachable(".pass-back, .immersive, .ride-controls button");
  }
  await page.setViewportSize(viewport);
  await page.locator(".pass-range .ticks button").last().click();
  await expect(page.locator(".pass-guide small")).toHaveText(endReason);
  await tap("Back to forecasts");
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

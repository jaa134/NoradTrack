import { expect, type Page } from "@playwright/test";
import { controls, offline, openTracker, test } from "./explorer";

test.beforeEach(async ({ page }) => {
  test.skip(offline, "Device APIs need a secure origin");

  // The orientation API can ask permission asynchronously even for simulated readings.
  await page.addInitScript(() => {
    Object.defineProperty(DeviceOrientationEvent, "requestPermission", {
      configurable: true,
      value: async () => "granted",
    });
  });

  await openTracker(page);
  const { tap, observe } = controls(page);
  await observe();
  await tap("Finder");
});

async function orient(page: Page, alpha: number | null, compass?: { heading: number; accuracy: number }) {
  await page.evaluate(
    ({ alpha, compass }) => {
      const event = new DeviceOrientationEvent("deviceorientation", {
        alpha,
        beta: alpha == null ? null : 114,
        gamma: 0,
      });
      if (compass)
        Object.assign(event, { webkitCompassHeading: compass.heading, webkitCompassAccuracy: compass.accuracy });
      window.dispatchEvent(event);
    },
    { alpha, compass },
  );
}

test("Finder handles simulated orientation and releases its camera on exit", async ({ page }) => {
  const { mobile, viewport, tap } = controls(page);
  await page.locator(".finder canvas").press("ArrowLeft");
  if (mobile) await page.setViewportSize({ width: 568, height: 320 });
  await tap("Finder settings");
  await expect(page.locator(".finder-settings")).toBeVisible();
  if (mobile) await expect(page.locator(".finder-bottom")).toBeHidden();
  await page.keyboard.press("Escape");
  await expect(page.locator(".finder-settings")).toBeHidden();
  await page.setViewportSize(viewport);
  await tap("Compass");

  await page.evaluate(() =>
    window.dispatchEvent(
      new DeviceOrientationEvent("deviceorientation", {
        absolute: true,
        alpha: 50,
        beta: 130,
        gamma: 0,
      }),
    ),
  );

  await expect(page.locator(".aim-label")).toContainText("310°");
  await tap("Camera");
  await expect(page.getByRole("button", { name: "Stop", exact: true })).toBeVisible();
  const stream = await page
    .locator("video")
    .evaluateHandle((video) => (video as HTMLVideoElement).srcObject as MediaStream);
  expect(await stream.evaluate((feed) => feed.getVideoTracks().some((t) => t.readyState === "live"))).toBe(true);
  expect(await stream.evaluate((feed) => feed.getAudioTracks().length)).toBe(0);
  await tap("Exit finder");

  await expect
    .poll(() => stream.evaluate((feed) => feed.getTracks().every((t) => t.readyState === "ended")))
    .toBe(true);
});

test("Finder keeps alignment in settings and switches to device guidance when available", async ({ page }) => {
  const { tap, mobile, button } = controls(page);
  const finder = page.locator(".finder");
  const aim = finder.locator(".aim-label");
  const settings = page.getByRole("region", { name: "Finder settings" });
  const offset = settings.getByRole("slider", { name: "Heading offset" });

  await tap("Compass");
  await orient(page, 50);
  await expect(aim).toContainText("Tilt 24°");
  await expect(aim).toContainText("Relative motion");
  await expect(finder).not.toContainText(/align|north/i);
  await expect(finder.locator(".finder-actions button")).toHaveCount(2);
  await tap("Finder settings");
  await expect(settings.getByRole("checkbox", { name: "Use device heading" })).toBeChecked();
  await expect(offset).toBeHidden();
  await settings.getByText("Advanced alignment").click();
  await expect(offset).toBeDisabled();
  if (mobile) await page.setViewportSize({ width: 568, height: 320 });
  await tap("Align with north");
  await expect(settings.getByRole("status")).toContainText("North aligned");
  await expect(offset).toHaveValue("50");
  await offset.press("ArrowRight");
  await expect(offset).toHaveValue("51");
  await tap("Reset to device heading");
  await expect(aim).toContainText("Relative motion");
  await tap("Align with north");
  await page.keyboard.press("Escape");
  await expect(aim).toContainText("Adjusted heading");
  await expect(finder).not.toContainText(/align|north/i);

  await orient(page, 50, { heading: 294, accuracy: 41 });
  await expect(aim).toContainText("294°");
  await expect(aim).toContainText("Low accuracy");
  await expect(finder).not.toContainText(/align|north/i);
  await tap("Finder settings");
  await expect(settings).toContainText("Accuracy ±41°");
  await expect(offset).toBeHidden();
  await settings.getByText("Advanced alignment").click();
  await expect(offset).toHaveValue("0");
  await expect(button("Reset to device heading")).toBeDisabled();
  await page.keyboard.press("Escape");
  await orient(page, 50, { heading: 294, accuracy: 9 });
  await expect(aim).toContainText("Device compass");

  await orient(page, null);
  await expect(aim).toContainText("Signal paused");
  await expect(aim).toContainText("294°");
  await orient(page, 50, { heading: 310, accuracy: 9 });
  await expect(aim).toContainText("Device compass");
  await expect(aim).toContainText("310°");
  await tap("Compass");
  await expect(aim).toContainText("Manual");
  await expect(aim).toContainText("310°");
});

test("Finder keeps permission feedback visible and manual aiming usable", async ({ page }) => {
  const { tap } = controls(page);
  await page.setViewportSize({ width: 568, height: 320 });
  await tap("Finder settings");
  const toggle = page.getByRole("checkbox", { name: "Use device heading" });
  await toggle.click();
  await orient(page, 40, { heading: 270, accuracy: 10 });
  await expect(toggle).toBeChecked();
  await expect(page.locator(".aim-label")).toContainText("270°");
  await toggle.click();
  await expect(toggle).not.toBeChecked();

  await page.evaluate(() => {
    Object.defineProperty(DeviceOrientationEvent, "requestPermission", { value: async () => "denied" });
  });

  await toggle.click();
  await expect(page.getByText("Motion access unavailable. Drag to aim manually.")).toBeInViewport();
  await expect(toggle).not.toBeChecked();

  await page.evaluate(() => {
    Object.defineProperty(window, "DeviceOrientationEvent", { value: undefined });
  });

  await toggle.click();
  await expect(page.getByText("Compass unavailable. Drag or use the arrow keys to aim.")).toBeInViewport();
  await expect(toggle).not.toBeChecked();
  await tap("Finder settings");
  const aim = page.locator(".aim-label");
  await expect(aim).toContainText("Manual");
  await page.locator(".finder canvas").press("ArrowRight");
  await expect(aim).toContainText("275°");
});

test("Finder guides the same predicted sighting through its live phases", async ({ page }) => {
  const { tap, button } = controls(page);
  await tap("Exit finder");
  await tap("Tonight");
  const subject = page.locator(".sky-pick > strong");
  await expect(subject).toBeVisible();
  await expect(page.locator(".drawer-body [role=status]")).toHaveCount(0);
  const name = await subject.innerText();

  await tap("Preview");
  const { start, end } = await page.getByLabel("Pass time").evaluate((element: HTMLInputElement) => ({
    start: Number(element.min),
    end: Number(element.max),
  }));

  await tap("Back to forecasts");
  await expect(subject).toHaveText(name);

  await tap("Find in live finder");
  const phase = page.locator(".finder-subject small");
  await expect(page.locator(".finder-subject span")).toHaveText(name);
  await expect(phase).toHaveText("Upcoming");
  await expect(button("Center target")).toBeHidden();

  await page.clock.setFixedTime(new Date(start - 120000));
  await expect(phase).toHaveText("Approaching");
  await expect(button("Center target")).toBeVisible();

  await page.clock.setFixedTime(new Date((start + end) / 2));
  await expect(phase).toHaveText("Visible now");
  await expect(page.locator(".finder-status")).toContainText("left");

  await page.clock.setFixedTime(new Date(end + 1000));
  await expect(phase).toHaveText("Pass complete");
  await expect(button("Center target")).toBeHidden();

  await page.clock.setFixedTime(new Date(end + 21000));
  await expect(phase).not.toHaveText("Pass complete");
});

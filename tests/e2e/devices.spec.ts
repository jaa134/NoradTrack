import { expect } from "@playwright/test";
import { controls, offline, openTracker, test } from "./explorer";

test("Finder handles simulated orientation and releases its camera on exit", async ({ page }) => {
  test.skip(offline, "Device APIs need a secure origin");
  // The orientation API can ask permission asynchronously even for simulated readings.
  await page.addInitScript(() => {
    Object.defineProperty(DeviceOrientationEvent, "requestPermission", {
      configurable: true,
      value: async () => "granted",
    });
  });
  await openTracker(page);
  const { mobile, viewport, tap, observe } = controls(page);
  await observe();
  await tap("Finder");
  await page.locator(".finder canvas").press("ArrowLeft");
  if (mobile) await page.setViewportSize({ width: 568, height: 320 });
  await tap("Alignment settings");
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

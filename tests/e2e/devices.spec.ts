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

async function openUpcomingPass(page: Page) {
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
  await page.clock.setFixedTime(new Date(start - 17 * 60 * 60_000));
  await tap("Camera");
  await expect(button("Stop")).toBeVisible();
  await expect(page.locator(".finder-subject span")).toHaveText(name);
  await expect(page.getByRole("timer")).toHaveText("Starts in 17h 0m 00s");
  await expect(page.getByRole("timer")).toBeInViewport({ ratio: 1 });
  return { start, end };
}

function guidancePixels(page: Page, region: "center" | "left") {
  return page.locator(".finder canvas").evaluate((canvas: HTMLCanvasElement, region) => {
    const ctx = canvas.getContext("2d")!;
    const { width, height } = canvas;
    const scale = width / canvas.clientWidth;
    const { data } =
      region === "left"
        ? ctx.getImageData(0, 0, 60 * scale, height)
        : ctx.getImageData(width / 2 - 16, height / 2 - 16, 32, 32);

    // Count the mint marker or arrow, excluding the white aiming ring and sky labels.
    let count = 0;

    for (let i = 0; i < data.length; i += 4) {
      if (data[i] === 119 && data[i + 1] === 255 && data[i + 2] === 218 && data[i + 3] === 255) count++;
    }

    return count;
  }, region);
}

// Chart and Finder use the same colors for the traveled and predicted parts of the pass.
function pathStrokes(page: Page) {
  return page.locator(".finder canvas, .sky-surface").evaluate((canvas: HTMLCanvasElement) => {
    const { data } = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height);
    let solid = 0,
      dashed = 0;

    for (let i = 0; i < data.length; i += 4) {
      if (data[i] === 88 && data[i + 1] === 233 && data[i + 2] === 201) solid++;
      if (data[i] === 177 && data[i + 1] === 255 && data[i + 2] === 236) dashed++;
    }

    return { solid: solid > 5, dashed: dashed > 5 };
  });
}

test("a paused pass repaints its path after the layer is toggled in Chart", async ({ page }) => {
  const { tap } = controls(page);
  await tap("Exit finder");
  await page.locator(".opportunity-action").click();
  await tap("Chart");
  const time = page.getByLabel("Pass time");
  const peak = await time.inputValue();
  const visible = { solid: true, dashed: true };
  await expect.poll(() => pathStrokes(page)).toEqual(visible);

  for (const enabled of [false, true]) {
    await tap("Layer settings");
    await page.getByLabel("Selected satellite path").setChecked(enabled);
    await tap("Close panel");
    await expect.poll(() => pathStrokes(page)).toEqual(enabled ? visible : { solid: false, dashed: false });
    await expect(time).toHaveValue(peak);
  }
});

test("Finder follows the paused preview from the dashed start to the solid end", async ({ page }) => {
  const { tap } = controls(page);
  await tap("Exit finder");
  await page.locator(".opportunity-action").click();
  const marks = page.locator(".pass-range .ticks button");
  await expect(marks).toHaveCount(3);

  for (const [index, expected] of [
    { solid: false, dashed: true },
    { solid: true, dashed: true },
    { solid: true, dashed: false },
  ].entries()) {
    await marks.nth(index).click();
    await expect(marks.nth(index)).toHaveAttribute("aria-pressed", "true");
    await tap("Finder");
    await expect(page.locator(".finder-subject small")).toHaveText(/^Preview · \d\d:\d\d$/);
    await expect.poll(() => pathStrokes(page)).toEqual(expected);
    await tap("Exit finder");
  }
});

test("Finder points back to the start when the phone turns away hours before a pass", async ({ page }) => {
  const { tap, mobile, button } = controls(page);
  if (mobile) await page.setViewportSize({ width: 320, height: 568 });

  const timer = page.getByRole("timer");
  await expect(timer).toHaveText(/^Starts in \d+h /);
  const before = await timer.innerText();
  await tap("Camera");
  await expect(button("Stop")).toBeVisible();
  await expect(timer).toBeInViewport({ ratio: 1 });
  await expect.poll(() => guidancePixels(page, "center")).toBeGreaterThan(60);
  await expect.poll(() => pathStrokes(page)).toEqual({ solid: false, dashed: true });

  // Turn a quarter turn clockwise from the predicted bearing, putting the start on the left.
  const aim = page.locator(".aim-label");
  const bearing = Number((await aim.innerText()).match(/(\d+)°/)![1]);
  await tap("Compass");
  await expect(aim).toContainText("Waiting for compass");
  await orient(page, 0);
  await expect(aim).toContainText("Relative motion");
  await expect.poll(() => pathStrokes(page)).toEqual({ solid: false, dashed: false });
  await orient(page, 0, { heading: (bearing + 90) % 360, accuracy: 5 });
  await expect(aim).toContainText("Device compass");
  await expect.poll(() => guidancePixels(page, "left")).toBeGreaterThan(60);
  await expect.poll(() => guidancePixels(page, "center")).toBe(0);
  await expect(timer).toHaveText(before);
});

test("Finder guides the same predicted sighting through its live phases", async ({ page }) => {
  const { button, tap } = controls(page);
  const { start, end } = await openUpcomingPass(page);
  const phase = page.locator(".finder-subject small");
  const timer = page.getByRole("timer");
  await expect(phase).toHaveText("Upcoming");
  await expect(button("Center target")).toBeVisible();
  await expect.poll(() => guidancePixels(page, "center")).toBeGreaterThan(60);
  await expect.poll(() => pathStrokes(page)).toEqual({ solid: false, dashed: true });

  await page.clock.setFixedTime(new Date(start - 17 * 60 * 60_000 + 1000));
  await expect(timer).toHaveText("Starts in 16h 59m 59s");

  await page.clock.setFixedTime(new Date(start - 5 * 60_000));
  await expect(phase).toHaveText("Approaching");
  await expect(timer).toHaveText("Starts in 5m 00s");
  await expect.poll(() => guidancePixels(page, "center")).toBeGreaterThan(60);
  await expect(button("Center target")).toBeVisible();

  await page.clock.setFixedTime(new Date(start - 1000));
  await expect(timer).toHaveText("Starts in 0m 01s");

  await page.clock.setFixedTime(new Date(start));
  await expect(phase).toHaveText("Visible now");
  await expect(timer).toContainText("left");

  await page.clock.setFixedTime(new Date((start + end) / 2));
  await expect(phase).toHaveText("Visible now");
  await expect(page.locator(".finder-status")).toContainText("Estimated visibility");
  await expect.poll(() => guidancePixels(page, "center")).toBe(0);
  await tap("Center target");
  await expect.poll(() => guidancePixels(page, "center")).toBeGreaterThan(60);
  await expect.poll(() => pathStrokes(page)).toEqual({ solid: true, dashed: true });

  await tap("Finder settings");
  const path = page.getByRole("checkbox", { name: "Satellite path" });
  await path.uncheck();
  await expect.poll(() => pathStrokes(page)).toEqual({ solid: false, dashed: false });
  await path.check();
  await tap("Finder settings");
  await expect.poll(() => pathStrokes(page)).toEqual({ solid: true, dashed: true });

  await page.clock.setFixedTime(new Date(end + 1000));
  await expect(phase).toHaveText("Pass complete");
  await expect.poll(() => pathStrokes(page)).toEqual({ solid: true, dashed: false });
  await expect(timer).toBeHidden();
  await expect(button("Center target")).toBeHidden();
  await expect.poll(() => guidancePixels(page, "center")).toBe(0);

  await page.clock.setFixedTime(new Date(end + 21000));
  await expect(phase).not.toHaveText("Pass complete");
});

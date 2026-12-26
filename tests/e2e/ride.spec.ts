import { expect, type Page } from "@playwright/test";
import { controls, openTracker, pausedOrbit, test } from "./explorer";

const overEurope = pausedOrbit(25544);

async function lookAhead(page: Page) {
  await controls(page).tap("Ahead");
  // A city can be visible in both lenses. Wait for its new screen position.
  await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));
}

test("Ride falls back to Ahead when WebGL 2 is unavailable", async ({ page }) => {
  await page.addInitScript(() => {
    const canvas = HTMLCanvasElement.prototype;

    canvas.getContext = new Proxy(canvas.getContext, {
      apply(getContext, target, args) {
        return args[0] === "webgl2" ? null : Reflect.apply(getContext, target, args);
      },
    });
  });

  await openTracker(page, overEurope);
  await expect(page.locator(".ride-controls button")).toHaveText(["Ahead", "Down"]);
  await expect(controls(page).button("Ahead")).toHaveAttribute("aria-pressed", "true");
});

test("Ride shows the country of a tapped city and clears the pin on a second tap", async ({ page }) => {
  await openTracker(page, overEurope);
  const { tap, mobile, button } = controls(page);
  const city = page.locator(".ride-labels .city").filter({ hasText: "Berlin" });
  const pin = page.locator(".ride-labels .pin");

  await lookAhead(page);
  await expect(city).toBeVisible();

  // The label passes pointer events through to the same canvas that handles drags.
  const box = (await city.boundingBox())!;
  const pick = (x: number, y: number) => (mobile ? page.touchscreen.tap(x, y) : page.mouse.click(x, y));
  await pick(box.x + box.width / 2, box.y + box.height / 2);
  await expect(pin).toContainText("Berlin");
  await expect(pin).toContainText("Germany");

  const card = (await pin.boundingBox())!;
  await pick(card.x + card.width / 2, card.y + 2);
  await expect(pin).toBeHidden();
  await expect(city).toBeVisible();

  await tap("Chase");
  await expect(button("Chase")).toHaveAttribute("aria-pressed", "true");
  await tap("Down");
  await expect(button("Down")).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".ride-labels .city:visible").first()).toBeVisible();
});

test.describe("landscape Ride", () => {
  test.use({ viewport: { width: 568, height: 320 } });

  test("a pin near the camera controls opens below its city", async ({ page }) => {
    await openTracker(page, overEurope);
    await lookAhead(page);
    const city = page.locator(".ride-labels .city").filter({ hasText: "Berlin" });
    await expect(city).toBeVisible();
    const box = (await city.boundingBox())!;
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;

    if (controls(page).mobile) await page.touchscreen.tap(x, y);
    else await page.mouse.click(x, y);

    const pin = page.locator(".ride-labels .pin");
    await expect(pin).toContainText("Germany");
    const card = (await pin.boundingBox())!;
    expect(card.y).toBeGreaterThan(y);
    expect(card.y + card.height).toBeLessThan((await page.locator("footer").boundingBox())!.y);
  });
});

async function dragChaseCamera(page: Page) {
  const { mobile, viewport, button, reachable } = controls(page);
  const x = Math.round(viewport.width * 0.35);
  const y = Math.round(viewport.height * 0.48);

  if (!mobile) {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 350, y + 100, { steps: 6 });
    await page.mouse.up();
    return;
  }

  const client = await page.context().newCDPSession(page);

  try {
    // Chromium can consume the next tap after a fling. Use timestamps in
    // seconds to model a 150 ms drag followed by 100 ms at rest.
    const releaseTime = Date.now() / 1000;

    await client.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ x, y }],
      timestamp: releaseTime - 0.25,
    });

    await client.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [{ x: x + 105, y: y + 55 }],
      timestamp: releaseTime - 0.1,
    });

    await expect(button("Recenter camera")).toBeVisible();
    await client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [], timestamp: releaseTime });
  } finally {
    await client.detach();
  }

  // Ride temporarily disables the lens controls while dragging.
  await reachable(".ride-controls button, .ride-meta button");
}

test("Ride opens in Chase and stays in Chase after dragging and recentering", async ({ page }) => {
  const { tap, button, reachable } = controls(page);
  const recenter = button("Recenter camera");
  const canvas = page.locator("canvas.surface");

  async function expectChase(position: "centered" | "rotated") {
    await expect(button("Chase")).toHaveAttribute("aria-pressed", "true");
    if (position === "centered") await expect(recenter).toBeHidden();
    else await expect(recenter).toBeVisible();
  }

  await openTracker(page, overEurope);
  await reachable(".ride-controls button");
  await expect(page.locator(".ride-controls button")).toHaveText(["Chase", "Ahead", "Down"]);
  await expectChase("centered");

  await dragChaseCamera(page);
  await expectChase("rotated");
  await expect(page.locator(".ride-labels .pin")).toHaveCount(0);

  await tap("Recenter camera");
  await expectChase("centered");

  await canvas.press("ArrowLeft");
  await expectChase("rotated");

  await canvas.press("Home");
  await expectChase("centered");
});

test("Ride geographic labels switch immediately and remember the setting on reload", async ({ page }) => {
  const { tap, mobile } = controls(page);
  const labels = page.locator(".ride-labels");
  const berlin = labels.getByText("Berlin", { exact: true });
  const toggle = page.getByRole("checkbox", { name: "Geographic labels" });

  await openTracker(page, overEurope);
  await lookAhead(page);
  await expect(berlin).toBeVisible();
  await tap("Layer settings");
  await expect(toggle).toBeChecked();
  await expect(labels).toBeVisible();
  await toggle.uncheck();
  await expect(labels).toHaveCount(0);
  await tap("Close panel");

  await page.reload();
  await expect(page.locator(".ride-meta")).toBeVisible();
  await lookAhead(page);
  await expect(labels).toHaveCount(0);
  await tap("Layer settings");
  await expect(toggle).not.toBeChecked();

  await toggle.check();
  await expect(labels).toBeVisible();
  // On phones the drawer covers Berlin. Only unobstructed markers should appear.
  if (mobile) await expect(berlin).toBeHidden();
  else await expect(berlin).toBeVisible();

  await tap("Close panel");
  await expect(berlin).toBeVisible();
  if (mobile) await tap("Layer settings");
  await tap("Hide controls");
  await expect(labels).toHaveCount(0);
  await tap("Show controls");
  await expect(berlin).toBeVisible();

  await tap("Globe");
  await expect(labels).toHaveCount(0);
  await tap("Layer settings");
  await expect(toggle).toHaveCount(0);
});

test("Ride keeps the lens controls, recenter and pause state accessible across layout changes", async ({ page }) => {
  const { reachable, capture, button } = controls(page);
  // Exercise a long family name alongside the recenter button at the sidebar breakpoint.
  await openTracker(page, pausedOrbit(64580));
  await expect(page.locator(".ride-meta small")).toContainText("YAM · EarthDaily");
  await expect(button("Chase")).toHaveAttribute("aria-pressed", "true");
  await page.locator("canvas.surface").press("ArrowLeft");

  // Include both sides of the short-screen, landscape and sidebar breakpoints.
  const sizes = [
    [320, 568],
    [320, 571],
    [390, 844],
    [568, 320],
    [650, 375],
    [651, 375],
    [768, 1024],
    [830, 570],
    [831, 571],
    [1366, 768],
    [1920, 1080],
  ] as const;

  for (const [width, height] of sizes) {
    await test.step(`${width} × ${height}`, async () => {
      await page.setViewportSize({ width, height });
      await expect(button("Recenter camera")).toBeVisible();
      await expect(page.locator(".timestamp").getByText("Paused")).toBeVisible();
      await reachable(".ride-controls button, .ride-meta button");
      await capture(`ride-${width}x${height}`);
    });
  }
});

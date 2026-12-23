import { expect } from "@playwright/test";
import { controls, openTracker, test } from "./explorer";

const overEurope = "?view=Ride&sat=25544&at=2026-12-20T05:40:40.000Z";

test("Ride shows the country of a tapped city and clears the pin on a second tap", async ({ page }) => {
  await openTracker(page, overEurope);
  const { tap, mobile, button, reachable } = controls(page);
  const city = page.locator(".ride-labels .city").filter({ hasText: "Berlin" });
  const pin = page.locator(".ride-labels .pin");

  await reachable(".ride-controls button");
  await expect(page.locator(".ride-controls button")).toHaveText(["Ahead", "Down", "Chase"]);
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

test("Chase orbits the satellite on drag and stays selected after recentering", async ({ page }) => {
  const { tap, button, mobile, viewport } = controls(page);
  await openTracker(page, overEurope);
  await tap("Chase");
  const x = Math.round(viewport.width * 0.35);
  const y = Math.round(viewport.height * 0.48);

  if (mobile) {
    const client = await page.context().newCDPSession(page);
    await client.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
    await client.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x + 105, y: y + 55 }] });
    await client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  } else {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 350, y + 100, { steps: 6 });
    await page.mouse.up();
  }

  await expect(button("Recenter camera")).toBeVisible();
  await expect(button("Chase")).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".ride-labels .pin")).toHaveCount(0);
  await tap("Recenter camera");
  await expect(button("Recenter camera")).toBeHidden();
  await page.locator("canvas.surface").press("ArrowLeft");
  await expect(button("Chase")).toHaveAttribute("aria-pressed", "true");
  await expect(button("Recenter camera")).toBeVisible();
  await page.locator("canvas.surface").press("Home");
  await expect(button("Recenter camera")).toBeHidden();
  await expect(button("Chase")).toHaveAttribute("aria-pressed", "true");
});

test("Ride geographic labels switch immediately and remember the setting on reload", async ({ page }) => {
  const { tap, mobile } = controls(page);
  const labels = page.locator(".ride-labels");
  const berlin = labels.getByText("Berlin", { exact: true });
  const toggle = page.getByRole("checkbox", { name: "Geographic labels" });

  await openTracker(page, overEurope);
  await expect(berlin).toBeVisible();
  await tap("Layer settings");
  await expect(toggle).toBeChecked();
  await expect(labels).toBeVisible();
  await toggle.uncheck();
  await expect(labels).toHaveCount(0);
  await tap("Close panel");

  await page.reload();
  await expect(page.locator(".ride-meta")).toBeVisible();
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
  const { tap, reachable, capture, button } = controls(page);
  await openTracker(page, overEurope);
  await tap("Chase");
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

import { readFileSync } from "node:fs";
import { expect, type Page } from "@playwright/test";
import { controls, openTracker, test } from "../e2e/explorer";

// Host fonts and live orbit positions vary across platforms. Keep panel geometry, controls and text real.
const font = readFileSync("node_modules/@fontsource/inter/files/inter-latin-400-normal.woff2", "base64");

for (const [label, width, height] of [
  ["desktop", 1360, 860],
  ["phone", 390, 844],
] as const) {
  test(label + " panel layouts", async ({ page }) => {
    await page.setViewportSize({ width, height });
    await openTracker(page);
    const { tap } = controls(page);

    await page.addStyleTag({
      content: `
      @font-face {font-family: Snapshot; src:url(data:font/woff2;base64,${font})}
      :root {font-family:Snapshot,sans-serif}
      .drawer {background:#0a1725 !important;backdrop-filter:none !important}
      .visual {visibility:hidden !important}
      main {background:#030914 !important}
    `,
    });

    await page.evaluate(() => document.fonts.ready);

    for (const [action, name] of [
      ["Layer settings", "layers"],
      ["Choose observation location", "observer"],
    ] as const) {
      await tap(action);
      if (name === "layers") await tap("Orbital overlays");
      const drawer = page.locator(".drawer");
      await expect(drawer).toBeVisible();

      await expect(drawer).toHaveScreenshot(label + "-" + name + ".png", {
        animations: "disabled",
        maxDiffPixelRatio: 0.006,
        scale: "css",
      });

      await tap("Close panel");
    }
  });
}

async function inspectScene(page: Page, crop: Buffer) {
  return page.evaluate(async (png) => {
    const image = new Image();
    image.src = "data:image/png;base64," + png;
    await image.decode();

    const { width, height } = image;
    const context = new OffscreenCanvas(width, height).getContext("2d")!;
    context.drawImage(image, 0, 0);

    const pixels = context.getImageData(0, 0, width, height).data;
    const green = (x: number, y: number) => pixels[4 * (y * width + x) + 1]!;
    let auroraPixels = 0;
    let brightPixels = 0;
    let darkSpikes = 0;
    let sharpEdges = 0;

    for (let y = 0; y < height; y++) {
      for (let x = 3; x < width - 3; x++) {
        const offset = 4 * (y * width + x);
        const center = green(x, y);

        // Green must stand out against both blue ocean and warm city lights.
        if (center - Math.max(pixels[offset]!, pixels[offset + 2]!) > 10) auroraPixels++;
        if (center > 100) brightPixels++;
        if (Math.abs(center - green(x + 1, y)) > 50) sharpEdges++;
        if (Math.min(green(x - 3, y), green(x + 3, y)) - center > 60) darkSpikes++;
      }
    }

    return { auroraPixels, brightPixels, darkSpikes, sharpEdges };
  }, crop.toString("base64"));
}

test("Map keeps the Tunisian coastline sharp in all three styles", async ({ page }) => {
  await page.setViewportSize({ width: 1360, height: 860 });

  await page.addInitScript(() => {
    localStorage.setItem("noradtrack.preferences.v1", JSON.stringify({ sun: false, path: false }));
  });

  await openTracker(page, "?view=Map&at=2026-12-19T18:45:00.000Z");
  const { tap } = controls(page);
  const map = page.locator(".ol-viewport");
  await tap("Fit Earth");
  await tap("Zoom in");

  const { x, y, width, height } = (await map.boundingBox())!;
  const centerX = x + width / 2;
  const centerY = y + height / 2;
  await page.mouse.move(centerX, centerY);
  await page.mouse.down();
  await page.mouse.move(centerX - 72, centerY + 247);
  await page.mouse.up();
  for (let i = 0; i < 3; i++) await tap("Zoom in");

  // Exclude text, satellite dots and controls so only map detail counts.
  await page.addStyleTag({ content: ".visual > canvas { visibility: hidden !important }" });
  const clip = { x: x + 70, y: y + 80, width: width - 190, height: height - 175 };

  for (const base of ["Dark", "Light", "Satellite"]) {
    await tap(base);
    await page.waitForLoadState("networkidle");

    await expect
      .poll(
        async () => {
          const crop = await page.screenshot({ clip });
          return (await inspectScene(page, crop)).sharpEdges;
        },
        { message: `Blurry coastline in ${base}` },
      )
      .toBeGreaterThan(100);
  }
});

async function frameGlobe(page: Page, dragTo: { x: number; y: number }, zoomSteps: number) {
  const { tap } = controls(page);
  const { width, height } = page.viewportSize()!;
  await page.emulateMedia({ reducedMotion: "reduce" });
  await tap("Fit Earth");

  // Fit Earth schedules the new camera pose for the next paint. Starting
  // a drag sooner can rotate from the opening satellite position instead.
  await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));

  await page.mouse.move(width / 2, height / 2);
  await page.mouse.down();
  await page.mouse.move(dragTo.x, dragTo.y, { steps: 3 });
  await page.mouse.up();

  for (let i = 0; i < zoomSteps; i++) await tap("Zoom in");
  await tap("Hide controls");
}

test("Globe keeps city lights sharp on both sides of the Gulf of Mexico", async ({ page }) => {
  await page.setViewportSize({ width: 1450, height: 878 });

  await page.addInitScript(() => {
    localStorage.setItem("noradtrack.preferences.v1", JSON.stringify({ clouds: false, path: false }));
  });

  await openTracker(page, "?view=Globe&at=2026-12-19T06:10:00.000Z");

  // From the home pose this drag centers the camera near 29° N, 93° W.
  await frameGlobe(page, { x: 965, y: 471 }, 4);

  // The global fallback smears bright lights across several pixels. Count
  // one-pixel changes to check the rendered detail, including the outer strips.
  for (const x of [0, 1330]) {
    await expect
      .poll(
        async () => {
          const crop = await page.screenshot({ clip: { x, y: 70, width: 110, height: 605 } });
          return (await inspectScene(page, crop)).sharpEdges;
        },
        { message: `Blurry city lights near x=${x}` },
      )
      .toBeGreaterThan(150);
  }
});

test("The Arctic aurora stays visible away from its brighter midnight sector", async ({ page }) => {
  await page.setViewportSize({ width: 1120, height: 820 });

  await page.addInitScript(() => {
    const earthFX = { aurora: true, quality: "High" };

    localStorage.setItem(
      "noradtrack.preferences.v1",
      JSON.stringify({ clouds: false, path: false, stars: false, earthFX }),
    );
  });

  await openTracker(page, "?view=Globe&at=2026-12-22T01:44:00.000Z");

  // Face the north magnetic pole and freeze the waves with reduced motion.
  await frameGlobe(page, { x: 738, y: 659 }, 2);

  async function greenPixels(x: number) {
    const crop = await page.screenshot({ clip: { x, y: 590, width: 218, height: 210 } });
    return (await inspectScene(page, crop)).auroraPixels;
  }

  // The last zoom can reach the canvas after all images finish loading.
  // Wait for both arcs to be visible in equal-sized regions.
  await expect(async () => {
    const dim = await greenPixels(280);
    const midnight = await greenPixels(697);

    expect(dim, "The quieter arc disappeared").toBeGreaterThan(350);
    expect(midnight, "The oval lost its brighter sector").toBeGreaterThan(dim * 2);
  }).toPass({ timeout: 10_000 });
});

for (const volume of [true, false]) {
  const layer = volume ? "volumetric" : "flat";

  test(`Ride clouds stay continuous at the antimeridian (${layer})`, async ({ page }) => {
    // STARLINK-34637 looks down on a dense cloud bank just east of New Zealand.
    await page.setViewportSize({ width: 1450, height: 878 });
    await page.emulateMedia({ reducedMotion: "no-preference" });

    await page.addInitScript((volume) => {
      localStorage.setItem("noradtrack.preferences.v1", JSON.stringify({ earthFX: { volume, quality: "High" } }));
    }, volume);

    await openTracker(page, "?view=Ride&sat=64776&at=2026-12-23T02:06:17.000Z");

    const localImagery = page.waitForResponse((response) => response.url().endsWith("/surface/863.webp"));
    await controls(page).tap("Down");
    await localImagery;
    await page.waitForLoadState("networkidle");

    // Inspect the cloud bank alone. A broken wrap produces a narrow diagonal
    // of dark pixels surrounded by bright clouds on both sides.
    const crop = await page.screenshot({ clip: { x: 925, y: 451, width: 235, height: 231 } });

    const { brightPixels, darkSpikes } = await inspectScene(page, crop);

    expect(brightPixels, "The cloud bank must be visible").toBeGreaterThan(10_000);
    expect(darkSpikes, "A dashed line crosses the clouds").toBeLessThan(10);
  });
}

test("Night lightning stays localized over the Pacific and respects reduced motion", async ({ page }) => {
  await page.setViewportSize({ width: 864, height: 540 });

  await page.addInitScript(() => {
    localStorage.setItem("noradtrack.preferences.v1", JSON.stringify({ earthFX: { lightning: true } }));
  });

  // The ISS is over dark ocean. Only the simulated flash lights this cloud bank.
  async function openPacific(reducedMotion: "reduce" | "no-preference") {
    await page.emulateMedia({ reducedMotion });
    await openTracker(page, "?view=Ride&sat=25544&at=2026-12-19T10:46:39.431Z");

    const { tap } = controls(page);
    await tap("Down");
    await tap("Hide controls");
    await page.waitForLoadState("networkidle");
  }

  async function countLitPixels() {
    const crop = await page.screenshot({ clip: { x: 360, y: 50, width: 320, height: 260 } });
    const { brightPixels } = await inspectScene(page, crop);
    return brightPixels;
  }

  // The camera can still be turning toward the paused flash after the images load.
  await openPacific("no-preference");
  await expect.poll(countLitPixels).toBeGreaterThan(300);
  expect(await countLitPixels()).toBeLessThan(12_000);

  await openPacific("reduce");
  expect(await countLitPixels()).toBe(0);
});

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

async function inspectScene(
  page: Page,
  crop: Buffer,
  { edgeThreshold = 50, previous }: { edgeThreshold?: number; previous?: Buffer } = {},
) {
  return page.evaluate(
    async ({ png, edgeThreshold, reference }) => {
      async function decode(source: string) {
        const image = new Image();
        image.src = "data:image/png;base64," + source;
        await image.decode();

        const { width, height } = image;
        const context = new OffscreenCanvas(width, height).getContext("2d")!;
        context.drawImage(image, 0, 0);
        return context.getImageData(0, 0, width, height);
      }

      const { width, height, data: pixels } = await decode(png);
      const prior = reference ? (await decode(reference)).data : undefined;
      const green = (x: number, y: number) => pixels[4 * (y * width + x) + 1]!;
      let changedPixels = 0;
      let auroraPixels = 0;
      let warmPixels = 0;
      let brightPixels = 0;
      let midtonePixels = 0;
      let darkSpikes = 0;
      let sharpEdges = 0;
      let forkedRows = 0;

      for (let y = 0; y < height; y++) {
        let previousLit = -1;
        let forked = false;

        for (let x = 3; x < width - 3; x++) {
          const offset = 4 * (y * width + x);
          const center = green(x, y);
          if (prior && Math.abs(center - prior[offset + 1]!) > 32) changedPixels++;

          // Green must stand out against both blue ocean and warm city lights.
          const red = pixels[offset]!;
          const blue = pixels[offset + 2]!;
          if (center - Math.max(red, blue) > 10) auroraPixels++;
          if (red > 130 && red > center + 40 && center > blue + 8) warmPixels++;

          // On a dark ocean, separate bright runs in one row distinguish
          // a forked discharge from a single wide patch of light.
          if (center > 100) {
            brightPixels++;
            if (previousLit >= 0 && x - previousLit > 6) forked = true;
            previousLit = x;
          } else if (center > 30) midtonePixels++;

          if (Math.abs(center - green(x + 1, y)) > edgeThreshold) sharpEdges++;
          if (Math.min(green(x - 3, y), green(x + 3, y)) - center > 60) darkSpikes++;
        }

        if (forked) forkedRows++;
      }

      return {
        changedPixels,
        auroraPixels,
        warmPixels,
        brightPixels,
        midtonePixels,
        darkSpikes,
        sharpEdges,
        forkedRows,
      };
    },
    { png: crop.toString("base64"), edgeThreshold, reference: previous?.toString("base64") },
  );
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
  await page.keyboard.press("Equal");

  const { x, y, width, height } = (await map.boundingBox())!;
  const centerX = x + width / 2;
  const centerY = y + height / 2;
  await page.mouse.move(centerX, centerY);
  await page.mouse.down();
  await page.mouse.move(centerX - 72, centerY + 247);
  await page.mouse.up();
  for (let i = 0; i < 3; i++) await page.keyboard.press("Equal");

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

// These scenes use the same viewport and home pose so the camera drags
// and pixel samples refer to the same places on every run.
async function openEarth(page: Page, utc: string, clouds: "clear" | "volumetric") {
  await page.setViewportSize({ width: 1450, height: 878 });

  await page.addInitScript((clouds) => {
    const settings = clouds === "clear" ? { clouds: false } : { earthFX: { volume: true, quality: "High" } };
    localStorage.setItem("noradtrack.preferences.v1", JSON.stringify({ ...settings, path: false }));
  }, clouds);

  await openTracker(page, `?view=Globe&at=2026-12-19T${utc}.000Z`);
}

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

  for (let i = 0; i < zoomSteps; i++) await page.keyboard.press("Equal");
  await tap("Hide controls");
}

test("Globe keeps city lights sharp on both sides of the Gulf of Mexico", async ({ page }) => {
  await openEarth(page, "06:10:00", "clear");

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

test("Chicago stays sharp during a zoom while the native tiles are pending", async ({ page }) => {
  await openEarth(page, "06:10:00", "clear");
  let overviewLoaded = false;

  // Capture fast responses, but give the tile its full wait after the camera moves.
  page.on("response", (response) => {
    if (response.ok() && response.url().endsWith("/surface/2/78.webp")) overviewLoaded = true;
  });

  await frameGlobe(page, { x: 947, y: 519 }, 4);
  await expect.poll(() => overviewLoaded, { message: "Chicago overview did not load" }).toBe(true);
  await page.waitForLoadState("networkidle");

  // Hold the incoming level so a fast local server cannot hide a blurry frame.
  const gate = Promise.withResolvers<undefined>();
  const native = /\/surface\/\d+\.webp$/;

  await page.route(native, async (route) => {
    await gate.promise;
    await route.continue();
  });

  try {
    const { tap } = controls(page);
    await tap("Show controls");
    const requested = page.waitForRequest(native);
    await page.keyboard.press("Equal");
    await requested;
    await tap("Hide controls");

    const crop = await page.screenshot({ clip: { x: 110, y: 90, width: 1120, height: 690 } });
    expect((await inspectScene(page, crop, { edgeThreshold: 12 })).sharpEdges).toBeGreaterThan(2500);
  } finally {
    gate.resolve(undefined);
    await page.unrouteAll({ behavior: "wait" });
  }
});

test("the Sun's reflection breaks into ripples over open water", async ({ page }) => {
  await openEarth(page, "20:10:00", "clear");
  await frameGlobe(page, { x: 1037, y: 314 }, 4);

  // The reflection here is clear of coastlines. A smooth highlight produces
  // very few changes between adjacent pixels even when the center is bright.
  await expect
    .poll(async () => {
      const crop = await page.screenshot({ clip: { x: 505, y: 410, width: 216, height: 216 } });
      return (await inspectScene(page, crop, { edgeThreshold: 4 })).sharpEdges;
    })
    .toBeGreaterThan(800);
});

test("clouds over Chicago pick up warm light from the city at night", async ({ page }) => {
  await openEarth(page, "06:10:00", "volumetric");
  await frameGlobe(page, { x: 948, y: 519 }, 5);
  await page.waitForLoadState("networkidle");

  // At this zoom the surface halo is off. The dense cloud bank over the
  // western shore stays gray unless it receives light from below.
  const crop = await page.screenshot({ clip: { x: 534, y: 305, width: 366, height: 255 } });
  expect((await inspectScene(page, crop)).warmPixels).toBeGreaterThan(10_000);
});

test("high clouds over the South Pacific catch the last sunlight", async ({ page }) => {
  await openEarth(page, "02:45:00", "volumetric");
  await frameGlobe(page, { x: 1030, y: 207 }, 4);

  // Open ocean avoids mistaking warm city lights for sunset.
  await expect
    .poll(async () => {
      const crop = await page.screenshot({ clip: { x: 620, y: 0, width: 830, height: 830 } });
      return (await inspectScene(page, crop)).warmPixels;
    })
    .toBeGreaterThan(3000);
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

for (const fail of [false, true]) {
  const scenario = fail ? "restores full color on failure" : "reveals the ISS with reduced motion";

  test(`Chase shows a cool preview while paused and ${scenario}`, async ({ page }) => {
    await page.setViewportSize({ width: 1360, height: 860 });
    await page.emulateMedia({ reducedMotion: fail ? "no-preference" : "reduce" });

    await page.addInitScript(() => {
      localStorage.setItem("noradtrack.preferences.v1", JSON.stringify({ rideLabels: false, clouds: false }));
    });

    const download = Promise.withResolvers<undefined>();

    await page.route("**/models/*.glb", async (route) => {
      await download.promise;
      if (fail) await route.abort();
      else await route.continue();
    });

    const { tap } = controls(page);
    await openTracker(page, "?view=Ride&sat=25544&at=2026-12-20T05:58:40.000Z");
    await tap("Hide controls");
    await page.mouse.move(680, 430);
    await page.mouse.down();
    await page.mouse.move(585, 525, { steps: 6 });
    await page.mouse.up();

    const clip = { x: 438, y: 343, width: 134, height: 204 };
    const panels = async () => inspectScene(page, await page.screenshot({ clip }));

    // Sample the left solar array. The preview has bright, cool cells, the
    // detailed array has dark cells, and the basic model has orange ones.
    try {
      await expect(async () => {
        const { warmPixels, brightPixels, sharpEdges } = await panels();
        expect(warmPixels).toBeLessThan(400);
        expect(sharpEdges).toBeGreaterThan(550);
        expect(brightPixels).toBeGreaterThan(9800);
      }).toPass({ timeout: 15000 });
    } finally {
      download.resolve(undefined);
    }

    if (fail) {
      await expect.poll(async () => (await panels()).warmPixels).toBeGreaterThan(8000);
      return;
    }

    await expect(async () => {
      const { warmPixels, brightPixels, sharpEdges } = await panels();
      expect(warmPixels).toBeLessThan(400);
      expect(sharpEdges).toBeGreaterThan(550);
      expect(brightPixels).toBeLessThan(8000);
    }).toPass({ timeout: 15000 });
  });
}

test("GPS Chase keeps the cloud layer stable as the satellite moves", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 });

  await page.addInitScript(() => {
    const earthFX = { quality: "High", volume: true, lightning: false };
    localStorage.setItem("noradtrack.preferences.v1", JSON.stringify({ earthFX, rideLabels: false }));
  });

  // A sunlit cloud bank below the solar arrays moves less than a pixel in
  // one second. Depth conflicts make hundreds of pixels blink on and off.
  const clip = { x: 548, y: 502, width: 160, height: 98 };

  async function cloudBank(at: string) {
    await openTracker(page, `?view=Ride&sat=43873&at=${at}`);
    await controls(page).tap("Hide controls");
    await page.waitForLoadState("networkidle");
    return page.screenshot({ clip });
  }

  const before = await cloudBank("2026-12-20T18:18:00.000Z");
  const after = await cloudBank("2026-12-20T18:18:01.000Z");
  const { brightPixels, changedPixels } = await inspectScene(page, after, { previous: before });

  expect(brightPixels).toBeGreaterThan(300);
  expect(changedPixels).toBeLessThan(50);
});

test("Ride Atlas resolves both sides of the English Channel without Earth tiles", async ({ page }) => {
  await page.setViewportSize({ width: 1420, height: 840 });

  await page.addInitScript(() => {
    localStorage.setItem("noradtrack.preferences.v1", JSON.stringify({ style: "Atlas", rideLabels: false }));
  });

  const textures: string[] = [];

  page.on("request", (request) => {
    if (request.url().includes("/textures/")) textures.push(request.url());
  });

  await openTracker(page, "?view=Ride&sat=25544&at=2026-12-20T05:40:40.000Z");
  await controls(page).tap("Down");

  // The world map can pass the edge check before the next frame starts
  // requesting local tiles, even after the initial network activity stops.
  await expect.poll(() => textures.some((url) => url.includes("/atlas/1/"))).toBe(true);
  await page.waitForLoadState("networkidle");

  // Both crops are clear of labels and controls. Count single-pixel changes
  // in brightness so enlarging the global texture cannot pass this check.
  async function edges(x: number) {
    const image = await page.screenshot({ clip: { x, y: 225, width: 255, height: 375 } });
    return (await inspectScene(page, image, { edgeThreshold: 17 })).sharpEdges;
  }

  await expect.poll(() => edges(442)).toBeGreaterThan(450);
  await expect.poll(() => edges(721)).toBeGreaterThan(280);
  expect(textures.some((url) => url.includes("/surface/"))).toBe(false);
});

test("Atlas recovers a missing world map and upgrades a widened Ride view", async ({ page }) => {
  await page.setViewportSize({ width: 640, height: 540 });

  await page.addInitScript(() => {
    localStorage.setItem("noradtrack.preferences.v1", JSON.stringify({ style: "Atlas" }));
  });

  const loaded: string[] = [];

  page.on("response", (response) => {
    if (response.ok() && response.url().includes("/atlas/world-")) loaded.push(response.url().split("/").pop()!);
  });

  await page.route("**/atlas/world-1024.webp", (route) => route.abort());

  await openTracker(page, "?view=Globe&sat=25544");
  await expect.poll(() => loaded).toContain("world-2048.webp");
  await controls(page).tap("Ride");
  await expect(page.locator(".ride-meta")).toHaveCount(1);
  expect(loaded).not.toContain("world-4096.webp");

  await page.setViewportSize({ width: 1280, height: 800 });
  await expect.poll(() => loaded).toContain("world-4096.webp");
});

test("Ride keeps distant city lights sharp without losing foreground detail", async ({ page }) => {
  await page.setViewportSize({ width: 1450, height: 878 });

  await page.addInitScript(() => {
    localStorage.setItem(
      "noradtrack.preferences.v1",
      JSON.stringify({ clouds: false, path: false, earthFX: { quality: "High" } }),
    );
  });

  // The ISS is crossing southern England. The bright coastline on the right
  // is far enough away for native tiles to fade out in the Ahead camera.
  await openTracker(page, "?view=Ride&sat=25544&at=2026-12-20T05:40:40.000Z");
  await controls(page).tap("Ahead");
  await controls(page).tap("Hide controls");

  async function sharpEdges(x: number, y: number, width: number, height: number) {
    const crop = await page.screenshot({ clip: { x, y, width, height } });
    return (await inspectScene(page, crop, { edgeThreshold: 32 })).sharpEdges;
  }

  // Check the thin strip just below the skyline separately. A sharp coast
  // farther down the screen can otherwise hide blurry lights at the limb.
  await expect.poll(() => sharpEdges(400, 350, 540, 38)).toBeGreaterThan(200);
  await expect.poll(() => sharpEdges(1150, 420, 295, 114)).toBeGreaterThan(600);
  await expect.poll(() => sharpEdges(800, 670, 420, 140)).toBeGreaterThan(1000);
});

for (const volume of [true, false]) {
  const layer = volume ? "volumetric" : "flat";

  test(`Ride clouds stay continuous at the antimeridian (${layer})`, async ({ page }) => {
    const { tap, button } = controls(page);

    // STARLINK-34637 looks down on a dense cloud bank just east of New Zealand.
    await page.setViewportSize({ width: 1450, height: 878 });
    await page.emulateMedia({ reducedMotion: "no-preference" });

    await page.addInitScript((volume) => {
      localStorage.setItem("noradtrack.preferences.v1", JSON.stringify({ earthFX: { volume, quality: "High" } }));
    }, volume);

    // Chase can start these downloads before switching to Down. Response
    // headers alone can arrive while the low-resolution clouds are still in use.
    const pendingImages = new Set(["/textures/clouds-4096.webp", "/textures/surface/863.webp"]);

    page.on("requestfinished", (request) => {
      if (request.existingResponse()?.ok()) pendingImages.delete(new URL(request.url()).pathname);
    });

    await openTracker(page, "?view=Ride&sat=64776&at=2026-12-23T02:06:17.000Z");
    await tap("Down");
    await expect(button("Down")).toHaveAttribute("aria-pressed", "true");
    await expect.poll(() => [...pendingImages], { timeout: 30_000, message: "Missing Ride imagery" }).toEqual([]);

    // Inspect the cloud bank alone. A broken wrap produces a narrow diagonal
    // of dark pixels surrounded by bright clouds on both sides.
    const clip = { x: 925, y: 451, width: 235, height: 231 };

    await expect(async () => {
      const crop = await page.screenshot({ clip });
      const { brightPixels, darkSpikes } = await inspectScene(page, crop);

      expect(brightPixels, "The cloud bank must be visible").toBeGreaterThan(10_000);
      expect(darkSpikes, "A dashed line crosses the clouds").toBeLessThan(10);
    }).toPass({ timeout: 15_000 });
  });
}

async function openLightningRide(page: Page, reducedMotion: "reduce" | "no-preference", at?: string) {
  await page.setViewportSize({ width: 864, height: 540 });
  await page.emulateMedia({ reducedMotion });

  await page.addInitScript(() => {
    // Adaptive resolution changes the number of bright pixels during live playback.
    const earthFX = { lightning: true, quality: "High" };
    localStorage.setItem("noradtrack.preferences.v1", JSON.stringify({ earthFX }));
  });

  const ride = "?view=Ride&sat=25544";
  await openTracker(page, at ? `${ride}&at=${at}` : ride);
  const { tap } = controls(page);
  await tap("Down");
  await tap("Layer settings");
  await tap("Hide controls");
  await page.waitForLoadState("networkidle");
}

test("Night lightning branches over the Pacific and respects reduced motion", async ({ page }) => {
  // The ISS is over dark ocean. Only the simulated flash lights this cloud bank.
  const at = "2026-12-19T10:46:39.431Z";

  async function inspectFlash() {
    const crop = await page.screenshot({ clip: { x: 360, y: 50, width: 320, height: 260 } });
    return inspectScene(page, crop);
  }

  await openLightningRide(page, "no-preference", at);

  // Forks can appear before the camera settles. Check the glow and
  // sharp branches together on the same frame of the paused strike.
  await expect(async () => {
    const flash = await inspectFlash();
    expect(flash.forkedRows).toBeGreaterThan(8);
    expect(flash.brightPixels).toBeGreaterThan(300);
    expect(flash.sharpEdges).toBeGreaterThan(flash.brightPixels * 0.2);
    expect(flash.midtonePixels, "The surrounding cloud should light up").toBeGreaterThan(flash.brightPixels * 3);
  }).toPass({ timeout: 10_000 });

  await openLightningRide(page, "reduce", at);
  expect((await inspectFlash()).brightPixels).toBe(0);
});

test("Night lightning can pulse twice more before the cloud goes dark", async ({ page }) => {
  // This North Atlantic strike has two return strokes. Sample the dark
  // intervals too, so a single lingering flash cannot pass the test.
  const start = Date.parse("2026-12-19T07:55:38.519Z");
  await page.clock.setFixedTime(new Date(start));
  await openLightningRide(page, "no-preference");

  async function brightPixels() {
    const crop = await page.screenshot({ clip: { x: 280, y: 70, width: 340, height: 190 } });
    return (await inspectScene(page, crop)).brightPixels;
  }

  await expect.poll(brightPixels).toBeGreaterThan(200);

  for (const [trough, peak] of [
    [136, 204],
    [326, 394],
  ] as const) {
    await page.clock.setFixedTime(new Date(start + trough));
    await expect.poll(brightPixels).toBeLessThan(80);

    await page.clock.setFixedTime(new Date(start + peak));
    await expect.poll(brightPixels).toBeGreaterThan(100);
  }

  await page.clock.setFixedTime(new Date(start + 1000));
  await expect.poll(brightPixels).toBeLessThan(10);
});

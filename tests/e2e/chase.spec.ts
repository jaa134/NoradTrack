import { expect, type Page } from "@playwright/test";
import { readSpacecraft } from "../fixtures/spacecraft";
import { controls, openTracker, pausedOrbit, test } from "./explorer";

declare global {
  interface Window {
    satelliteByIndexCount: Map<number, number>;
  }
}

function trackModelRequests(page: Page) {
  const models: string[] = [];

  page.on("request", (request) => {
    if (request.url().endsWith(".glb")) models.push(new URL(request.url()).pathname);
  });

  return models;
}

// Check actual draws so a failed decode followed by a preview mesh cannot pass.
async function trackMeshDraws(page: Page) {
  await page.addInitScript(() => {
    const gl = WebGL2RenderingContext.prototype;
    const draw = gl.drawElements;
    window.satelliteByIndexCount = new Map();

    gl.drawElements = function (mode, count, type, offset) {
      draw.call(this, mode, count, type, offset);

      // Shared designs have identical index counts. Record which satellite
      // the worker had positioned when the renderer drew this mesh.
      const frame = window.lastFrame;
      if (mode === this.TRIANGLES && frame?.detail) window.satelliteByIndexCount.set(count, frame.id);
    };
  });
}

async function expectMeshDraw(page: Page, id: number, path: string) {
  const { indices } = readSpacecraft(path);

  await expect
    .poll(() => page.evaluate((count) => window.satelliteByIndexCount.get(count), indices), {
      message: `Expected ${path} to be drawn for NORAD ${id}`,
    })
    .toBe(id);
}

test("Chase loads only the selected ISS model and supports zoom without selecting Earth", async ({ page }) => {
  const { tap, button, mobile, viewport } = controls(page);
  const models = trackModelRequests(page);
  const errors: string[] = [];

  page.on("console", (message) => {
    if (message.type() === "error" && /shader|webgl/i.test(message.text())) errors.push(message.text());
  });

  await openTracker(page, pausedOrbit(25544, "Globe"));
  expect(models).toEqual([]);
  await tap("Ride");
  const lenses = page.getByRole("group", { name: "Satellite camera" }).getByRole("button");
  await expect(lenses).toHaveText(["Chase", "Ahead", "Down"]);
  await expect(button("Chase")).toHaveAttribute("aria-pressed", "true");

  const quality = mobile ? "compact" : "standard";
  await expect.poll(() => models).toEqual([`/models/iss-${quality}.glb`]);
  await page.waitForLoadState("networkidle");

  const meta = page.locator(".ride-meta small");
  const x = Math.round(viewport.width / 2);
  const y = Math.round(viewport.height / 2);

  if (mobile) {
    const client = await page.context().newCDPSession(page);
    const fingers = (gap: number) => [
      { x: x - gap, y, id: 1 },
      { x: x + gap, y, id: 2 },
    ];

    await client.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: fingers(40) });
    await client.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: fingers(80) });
    await client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  } else {
    await page.mouse.move(x, y);
    await page.mouse.wheel(0, -350);
  }

  await expect(meta).toContainText("2.0×");
  await expect(page.locator(".ride-labels .pin")).toHaveCount(0);
  await expect(button("Chase")).toHaveAttribute("aria-pressed", "true");

  await tap("Recenter camera");
  await expect(button("Recenter camera")).toBeHidden();
  await page.locator("canvas.surface").press("Equal");
  await expect(meta).toContainText("1.2×");
  await page.locator("canvas.surface").press("Home");
  await expect(button("Recenter camera")).toBeHidden();

  await tap("Ahead");
  await tap("Globe");
  await tap("Ride");
  await expect(button("Ahead")).toHaveAttribute("aria-pressed", "true");

  await tap("Chase");
  await expect(meta).toContainText("Pinch or scroll");
  expect(models).toHaveLength(1);
  expect(errors).toEqual([]);
});

async function openChase(page: Page, initialId: number, initialModel: string) {
  const { tap, mobile } = controls(page);
  const quality = mobile ? "compact" : "standard";
  const requests = trackModelRequests(page);
  const expectedRequests: string[] = [];
  const search = page.getByRole("searchbox");
  const summary = page.locator(".summary");

  // Keep the real spacecraft and shadows, but skip unrelated work on the software GPU.
  await page.addInitScript(() => {
    const settings = { clouds: false, earthFX: { terrain: false } };
    localStorage.setItem("noradtrack.preferences.v1", JSON.stringify(settings));
  });

  await trackMeshDraws(page);

  async function expectModel(id: number, model: string) {
    const path = `/models/${model}-${quality}.glb`;
    if (expectedRequests.at(-1) !== path) expectedRequests.push(path);

    await expect(summary).toContainText(`NORAD ${id}`);
    await expectMeshDraw(page, id, path);
    expect(requests).toEqual(expectedRequests);
  }

  await openTracker(page, pausedOrbit(initialId));
  await expectModel(initialId, initialModel);

  return async function choose(id: number, model: string) {
    await tap("Find a satellite");
    await search.fill(String(id));
    await search.press("Enter");
    await expectModel(id, model);
  };
}

test("Chase draws the selected spacecraft and reuses the OneWeb design", async ({ page }) => {
  const choose = await openChase(page, 20580, "hubble");
  const cameraHint = page.locator(".ride-meta small");

  await choose(43873, "gps");
  await choose(64776, "starlink");

  await choose(44057, "oneweb");
  await page.locator("canvas.surface").press("Equal");
  await expect(cameraHint).toContainText("1.2×");

  // The second OneWeb satellite reuses the mesh but starts with a fresh camera.
  await choose(44058, "oneweb");
  await expect(cameraHint).toContainText("OneWeb · Pinch or scroll");

  await choose(48274, "tiangong");
});

test("Chase draws both YAM designs, Gravitas, Qianfan, Aqua and the generic fallback", async ({ page }) => {
  const choose = await openChase(page, 63254, "longbow");

  await choose(64580, "earthdaily");
  await choose(68495, "gravitas");
  await choose(60379, "qianfan");
  await choose(27424, "aqua");

  await choose(28376, "generic");
  await expect(page.locator(".ride-meta small")).toContainText("Generic");
});

test("Chase keeps drawing the current model until High graphics are ready", async ({ page }) => {
  const { tap, mobile } = controls(page);
  const gpsId = 43873;
  const initial = mobile ? "/models/gps-compact.glb" : "/models/gps-standard.glb";
  const upgrade = "/models/gps-high.glb";
  const models = trackModelRequests(page);
  const download = Promise.withResolvers<undefined>();

  await trackMeshDraws(page);

  await page.route("**" + upgrade, async (route) => {
    await download.promise;
    await route.continue();
  });

  try {
    await openTracker(page, pausedOrbit(gpsId));
    await expectMeshDraw(page, gpsId, initial);
    await tap("Layer settings");
    await page.getByRole("button", { name: /^Earth\b/, expanded: false }).click();
    await page.getByRole("group", { name: "Earth graphics" }).getByRole("button", { name: "High" }).click();
    await expect.poll(() => models).toEqual([initial, upgrade]);

    // Require a fresh draw while the replacement is blocked, even on a paused orbit.
    await page.evaluate(() => window.satelliteByIndexCount.clear());
    await tap("Close panel");
    await expectMeshDraw(page, gpsId, initial);
  } finally {
    download.resolve(undefined);
  }

  await expectMeshDraw(page, gpsId, upgrade);
  expect(models).toEqual([initial, upgrade]);
});

test("battery saver skips the detailed ISS and a failed download leaves Chase usable", async ({ page }) => {
  const { tap, button } = controls(page);
  let requests = 0;

  await page.route("**/models/*.glb", (route) => {
    requests++;
    return route.abort();
  });

  await page.addInitScript(() => {
    if (!localStorage.getItem("noradtrack.preferences.v1")) {
      localStorage.setItem("noradtrack.preferences.v1", JSON.stringify({ power: true }));
    }
  });

  await openTracker(page, pausedOrbit(25544));
  await expect(button("Chase")).toHaveAttribute("aria-pressed", "true");
  await page.waitForLoadState("networkidle");
  expect(requests).toBe(0);

  await tap("Layer settings");
  await page.getByRole("button", { name: /^Performance/ }).click();
  await page.getByRole("checkbox", { name: /Battery saver/ }).uncheck();
  await tap("Close panel");

  await expect.poll(() => requests).toBe(1);
  await page.locator("canvas.surface").press("ArrowRight");
  await tap("Recenter camera");
  await expect(button("Chase")).toHaveAttribute("aria-pressed", "true");
  expect(requests).toBe(1);
});

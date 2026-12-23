import { expect, type Page } from "@playwright/test";
import { readSpacecraft } from "../fixtures/spacecraft";
import { controls, openTracker, pausedOrbit, test } from "./explorer";

declare global {
  interface Window {
    drawnMeshes: Set<number>;
  }
}

function trackModelRequests(page: Page) {
  const models: string[] = [];

  page.on("request", (request) => {
    if (request.url().endsWith(".glb")) models.push(new URL(request.url()).pathname);
  });

  return models;
}

// A successful download alone would also pass if decoding fell back to the basic mesh.
async function trackMeshDraws(page: Page) {
  await page.addInitScript(() => {
    const gl = WebGL2RenderingContext.prototype;
    const draw = gl.drawElements;
    window.drawnMeshes = new Set();

    gl.drawElements = function (mode, count, type, offset) {
      draw.call(this, mode, count, type, offset);
      if (mode === this.TRIANGLES) window.drawnMeshes.add(count);
    };
  });
}

async function waitForMesh(page: Page, path: string) {
  const { indices } = readSpacecraft(path);
  await page.waitForFunction((count) => window.drawnMeshes.has(count), indices, { timeout: 15000 });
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

test("Chase draws the selected spacecraft and reuses shared designs", async ({ page }) => {
  const { tap, mobile } = controls(page);
  const quality = mobile ? "compact" : "standard";
  const models = trackModelRequests(page);
  const expected: string[] = [];
  await trackMeshDraws(page);

  async function choose(id: string, model?: string) {
    await tap("Find a satellite");
    const search = page.getByRole("searchbox");
    await search.fill(id);
    await search.press("Enter");
    await expect(page.locator(".summary")).toContainText("NORAD " + id);
    if (model) await expectDraw(model);
  }

  async function expectDraw(name: string) {
    const path = `/models/${name}-${quality}.glb`;
    expected.push(path);
    await waitForMesh(page, path);
    expect(models).toEqual(expected);
  }

  await openTracker(page, pausedOrbit(20580));
  await expectDraw("hubble");

  await choose("43873", "gps");
  await choose("64776", "starlink");
  await choose("48274", "tiangong");

  // A second OneWeb satellite should reuse the mesh but start with a fresh camera.
  await choose("44057", "oneweb");
  await page.locator("canvas.surface").press("Equal");
  await expect(page.locator(".ride-meta small")).toContainText("1.2×");
  await choose("44058");
  await expect(page.locator(".ride-meta small")).toContainText("OneWeb · Pinch or scroll");

  await choose("63254", "longbow");
  await choose("64580", "earthdaily");
  await choose("68495", "gravitas");

  await choose("60379", "qianfan");
  await choose("27424", "aqua");

  await choose("28376", "generic");
  await expect(page.locator(".ride-meta small")).toContainText("Generic");
  await page.waitForLoadState("networkidle");
  expect(models).toEqual(expected);
});

test("Chase keeps drawing the current model until High graphics are ready", async ({ page }) => {
  const { tap, mobile } = controls(page);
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
    await openTracker(page, pausedOrbit(43873));
    await waitForMesh(page, initial);
    await tap("Layer settings");
    await page.getByRole("button", { name: /^Earth\b/, expanded: false }).click();
    await page.getByRole("group", { name: "Earth graphics" }).getByRole("button", { name: "High" }).click();
    await expect.poll(() => models).toEqual([initial, upgrade]);

    // Require a fresh draw while the replacement is blocked, even on a paused orbit.
    await page.evaluate(() => window.drawnMeshes.clear());
    await tap("Close panel");
    await waitForMesh(page, initial);
  } finally {
    download.resolve(undefined);
  }

  await waitForMesh(page, upgrade);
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

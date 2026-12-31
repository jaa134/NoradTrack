import { expect, type Locator, type Page } from "@playwright/test";
import { controls, openTracker, pausedOrbit, test } from "./explorer";

const laptop = { width: 1366, height: 768 };
const portrait = { width: 390, height: 844 };
const landscape = { width: 844, height: 390 };

async function expectFullScreen(page: Page, selector: string) {
  const viewport = page.viewportSize()!;
  await expect.poll(() => page.locator(selector).boundingBox()).toEqual({ x: 0, y: 0, ...viewport });
}

async function expectMapCoverage(page: Page) {
  await expectFullScreen(page, ".ol-viewport");
  await expectFullScreen(page, "canvas.overlay");

  // A full-size map can still have empty bands outside the projected world.
  const imagery = page.locator(".ol-viewport canvas").first();

  await expect
    .poll(() =>
      imagery.evaluate((canvas: HTMLCanvasElement) => {
        const ctx = canvas.getContext("2d")!;
        const opaque = (x: number, y: number) => ctx.getImageData(x, y, 1, 1).data[3] === 255;
        const right = canvas.width - 3;
        const bottom = canvas.height - 3;
        return opaque(2, 2) && opaque(right, 2) && opaque(2, bottom) && opaque(right, bottom);
      }),
    )
    .toBe(true);
}

async function expectFittedMap(page: Page) {
  // The fitted world has a 2:1 aspect ratio. Measure painted pixels, since
  // the canvas fills the screen even when the map has empty margins.
  const imagery = page.locator(".ol-viewport canvas").first();
  const { width, height } = page.viewportSize()!;
  const fittedHeight = Math.min(width / 2, height);

  const paintedHeight = () =>
    imagery.evaluate((canvas: HTMLCanvasElement) => {
      const ctx = canvas.getContext("2d")!;
      const { data } = ctx.getImageData(Math.floor(canvas.width / 2), 0, 1, canvas.height);
      let rows = 0;

      for (let i = 3; i < data.length; i += 4) {
        if (data[i]! >= 128) rows++;
      }

      return (rows * innerHeight) / canvas.height;
    });

  await expect.poll(async () => Math.abs((await paintedHeight()) - fittedHeight)).toBeLessThanOrEqual(1);
}

async function openMap(page: Page, url = pausedOrbit(25544, "Map")) {
  await openTracker(page, url);
  await expectMapCoverage(page);
}

async function checkMapSizes(page: Page, sizes: [number, number][]) {
  const { reachable } = controls(page);

  for (const [width, height] of sizes) {
    await page.setViewportSize({ width, height });
    await expectMapCoverage(page);
    await reachable(".map-options button");
  }
}

test("Globe and Map fill tablet and desktop windows as the sidebar and controls change", async ({ page }) => {
  const { tap } = controls(page);
  await page.setViewportSize(laptop);
  await openTracker(page, pausedOrbit(25544, "Globe"));
  await expectFullScreen(page, "canvas.surface");
  await tap("Collapse sidebar");
  await expectFullScreen(page, "canvas.surface");
  await tap("Expand sidebar");
  await tap("Map");
  await expectMapCoverage(page);
  await tap("Collapse sidebar");
  await expectMapCoverage(page);
  await tap("Expand sidebar");

  await checkMapSizes(page, [
    [1920, 1080],
    [2560, 1080],
    [1051, 900],
    [831, 571],
    [1024, 768],
  ]);

  await tap("Hide controls");
  await expectMapCoverage(page);
  await tap("Show controls");

  // Enlarging a manually positioned map must keep the edges filled too.
  await page.mouse.move(600, 350);
  await page.mouse.down();
  await page.mouse.move(520, 400, { steps: 8 });
  await page.mouse.up();
  await page.setViewportSize({ width: 1920, height: 1080 });
  await expectMapCoverage(page);
  await tap("Globe");
  await expectFullScreen(page, "canvas.surface");
  await page.setViewportSize({ width: 1024, height: 768 });
  await expectFullScreen(page, "canvas.surface");
});

test("Globe and Map extend behind phone controls in portrait and landscape", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 664 });
  const { tap, mobile } = controls(page);
  await openTracker(page, pausedOrbit(25544, "Globe"));
  await expectFullScreen(page, "canvas.surface");

  // Pick the rendered marker, which is offset from the physical screen center.
  const marker = page.locator(".marker.tracked i");
  await expect(marker).toBeVisible();
  const box = (await marker.boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  if (mobile) await page.touchscreen.tap(x, y);
  else await page.mouse.click(x, y);
  await expect(page.getByRole("heading", { name: "Satellite", exact: true })).toBeVisible();
  await tap("Close panel");

  await tap("Layer settings");
  await tap("Hide controls");
  await expectFullScreen(page, "canvas.surface");
  await expect(marker).toBeHidden();
  await tap("Show controls");
  await expect.poll(async () => (await marker.boundingBox())?.y).toBeCloseTo(box.y, 0);

  await tap("Map");

  await checkMapSizes(page, [
    [390, 664],
    [844, 390],
    [320, 568],
    [390, 844],
  ]);

  await tap("Satellite");
  await page.keyboard.press("Equal");
  await tap("Fit Earth");
  await tap("Globe");
  await expectFullScreen(page, "canvas.surface");
  await page.setViewportSize(landscape);
  await expectFullScreen(page, "canvas.surface");
});

test("Hide controls moves from Layers to the header and always leaves a way back", async ({ page }) => {
  const { tap, button, reachable } = controls(page);
  await openMap(page);
  await expect(page.getByRole("button", { name: /^Zoom (in|out)$/ })).toHaveCount(0);

  for (const size of [portrait, landscape, { width: 320, height: 568 }]) {
    await page.setViewportSize(size);
    await expect(page.locator(".brand")).toBeHidden();
    await expect(button("Hide controls")).toBeHidden();
    await tap("Layer settings");
    await tap("Hide controls");
    await expect(page.locator(".drawer")).toHaveCount(0);
    await reachable(".restore-controls");
    await tap("Show controls");
    await expect(button("Layer settings")).toBeVisible();
  }

  for (const size of [{ width: 768, height: 1024 }, { width: 831, height: 571 }, laptop]) {
    await page.setViewportSize(size);
    await reachable(".head-tools .hide-controls, nav button");
    await expect(page.locator(".brand")).toBeVisible({ visible: size.width > 1050 });
    await tap("Hide controls");
    await expect(button("Show controls")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(button("Hide controls")).toBeVisible();
  }
});

test("returning after a resize refits Globe and keeps Map filled", async ({ page }) => {
  const { tap } = controls(page);
  await page.setViewportSize(portrait);
  await openTracker(page, pausedOrbit(25544, "Globe"));

  const marker = page.locator(".marker.tracked i");
  await expect(marker).toBeVisible();
  const original = (await marker.boundingBox())!;

  // Rotate once on Globe and back while Map owns the viewport.
  await page.setViewportSize(landscape);
  await expect.poll(async () => (await marker.boundingBox())?.x).toBeGreaterThan(300);
  await tap("Map");
  await expectMapCoverage(page);
  await page.setViewportSize(portrait);
  await expectMapCoverage(page);
  await tap("Globe");
  await expect.poll(async () => (await marker.boundingBox())?.x).toBeCloseTo(original.x, 0);
  await expect.poll(async () => (await marker.boundingBox())?.y).toBeCloseTo(original.y, 0);

  // The camera handed off by a phone must still fill a larger window.
  await page.keyboard.press("Equal");
  await page.setViewportSize({ width: 1920, height: 1080 });
  await tap("Map");
  await expectMapCoverage(page);
});

test("double-click zoom survives hiding the controls and reopening Map", async ({ page }) => {
  const { button, tap } = controls(page);
  await page.setViewportSize(laptop);
  await openMap(page);

  // Zoom south of the ISS until its marker is above the visible map.
  const recenter = button("Center selected satellite");
  await expect(recenter).toHaveCount(0);
  await page.mouse.dblclick(683, 540);
  await page.clock.setFixedTime(new Date("2026-12-19T20:05:01Z"));
  await expect(recenter).toBeVisible();

  await tap("Hide controls");
  await expectMapCoverage(page);
  await tap("Show controls");
  await tap("Globe");
  await expectFullScreen(page, "canvas.surface");
  await tap("Map");
  await expectMapCoverage(page);
  await expect(recenter).toBeVisible();
  await tap("Fit Earth");
  await expect(recenter).toHaveCount(0);
});

test("the laptop globe stays centered as the sidebar toggles", async ({ page }) => {
  await page.setViewportSize(laptop);
  await openTracker(page, pausedOrbit(25544, "Globe"));
  const { tap, button } = controls(page);
  const marker = page.locator(".marker.tracked i");
  await expect(marker).toBeVisible();
  const original = (await marker.boundingBox())!;

  // Wait for ResizeObserver and the next camera paint before comparing
  // the marker. A paused satellite should stay in the same position.
  for (const [action, next] of [
    ["Collapse sidebar", "Expand sidebar"],
    ["Expand sidebar", "Collapse sidebar"],
  ] as const) {
    await tap(action);
    await expect(button(next)).toBeVisible();

    await page.evaluate(async () => {
      const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      await frame();
      await frame();
    });

    expect(await marker.boundingBox()).toEqual(original);
  }
});

test("an ISS pin at the date line stays in view", async ({ page }) => {
  await page.setViewportSize(laptop);
  await openMap(page, "?view=Map&sat=25544&at=2026-12-20T04:52:04.000Z");
  await expect(page.locator(".summary")).toContainText("km/s");
  await expect(controls(page).button("Center selected satellite")).toHaveCount(0);
});

test("Fit Earth preserves the whole world during rotation and when reopening Map", async ({ page }) => {
  const { tap } = controls(page);
  await page.setViewportSize(portrait);
  await openMap(page);

  await tap("Fit Earth");
  await expectFittedMap(page);

  for (const size of [landscape, portrait, landscape]) {
    await page.setViewportSize(size);
    await expectFittedMap(page);
  }

  await tap("Globe");
  await expectFullScreen(page, "canvas.surface");
  await page.setViewportSize(portrait);
  await tap("Map");
  await expectFittedMap(page);
});

test("Map finishes a zoom across sidebar changes and a switch to Globe", async ({ page }) => {
  const { tap, button } = controls(page);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.setViewportSize(laptop);
  await openMap(page);

  // At this time one zoom step moves the ISS just beyond the top edge.
  // Hold the map animation partway through each step until the layout changes.
  const recenter = button("Center selected satellite");
  await expect(recenter).toHaveCount(0);
  await page.keyboard.press("Equal");
  await page.clock.setFixedTime(new Date("2026-12-19T20:05:00.050Z"));
  await tap("Collapse sidebar");
  await expect(button("Expand sidebar")).toBeVisible();
  await page.clock.setFixedTime(new Date("2026-12-19T20:05:01Z"));
  await expect(recenter).toBeVisible();

  await page.keyboard.press("Minus");
  await page.clock.setFixedTime(new Date("2026-12-19T20:05:01.050Z"));
  await tap("Globe");
  await expectFullScreen(page, "canvas.surface");
  await page.clock.setFixedTime(new Date("2026-12-19T20:05:02Z"));
  await tap("Map");
  await expectMapCoverage(page);
  await expect(page.locator(".summary")).toContainText("km/s");
  await expect(recenter).toHaveCount(0);
});

test("the Globe catalog warning stays below the tabs and clears the center in landscape", async ({ page }) => {
  const { mobile, reachable } = controls(page);
  await page.clock.setFixedTime(new Date("2026-12-24T20:05:00Z"));
  await openTracker(page, pausedOrbit(25544, "Globe"));
  const tabs = page.getByRole("navigation", { name: "Viewpoint" });
  const warning = page.getByRole("button", { name: /Catalog over/ });
  await expect(warning).toBeVisible();

  if (mobile) {
    const client = await page.context().newCDPSession(page);
    await client.send("Emulation.setSafeAreaInsetsOverride", { insets: { top: 59, bottom: 34, left: 0, right: 0 } });
  }

  for (const width of [831, 836, 1024, 1050, 1051]) {
    await page.setViewportSize({ width, height: 742 });
    const nav = (await tabs.boundingBox())!;
    const notice = (await warning.boundingBox())!;
    const gap = notice.y - (nav.y + nav.height);
    expect(gap, `clearance at ${width}px`).toBeGreaterThanOrEqual(8);
    expect(gap, `clearance at ${width}px`).toBeLessThanOrEqual(24);
  }

  for (const size of [{ width: 568, height: 320 }, landscape]) {
    await page.setViewportSize(size);
    await reachable(".search, .indicators .warning");
    const notice = (await warning.boundingBox())!;
    expect(notice.x + notice.width).toBeLessThan(size.width / 2 - 100);
  }
});

test("a catalog warning leaves the ISS tappable on a small landscape map", async ({ page }) => {
  const { mobile, reachable } = controls(page);
  await page.setViewportSize({ width: 568, height: 320 });
  await page.clock.setFixedTime(new Date("2026-12-24T20:05:00Z"));
  await openMap(page);
  await expect(page.locator(".indicators .warning")).toBeVisible();
  await reachable(".map-options button, .indicators .warning");

  // This orbit places the ISS directly under the basemap controls.
  if (mobile) await page.touchscreen.tap(284, 134);
  else await page.mouse.click(284, 134);
  await expect(page.getByRole("heading", { name: "Satellite", exact: true })).toBeVisible();
});

async function expectMenuAction(action: Locator) {
  await expect(action).toBeVisible();
  await action.scrollIntoViewIfNeeded();

  if (!test.info().project.use.isMobile) {
    await action.hover();
    await expect(action).not.toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  }

  const spacing = await action.evaluate((element) => {
    const style = getComputedStyle(element);
    return {
      padding: Math.min(parseFloat(style.paddingLeft), parseFloat(style.paddingRight)),
      overflow: element.scrollWidth - element.clientWidth,
    };
  });

  expect(spacing.padding).toBeGreaterThanOrEqual(8);
  expect(spacing.overflow).toBe(0);
  await expect(action).toHaveCSS("border-bottom-width", "0px");
}

test("panel buttons and source links have padded, borderless highlights", async ({ page }) => {
  const { button, tap } = controls(page);
  await openTracker(page);

  await page.locator(".summary .quick").click();
  await expectMenuAction(button("Upcoming passes"));
  await tap("Upcoming passes");
  await tap("Choose a location");
  await expectMenuAction(button("Pick on map"));
  await tap("Close panel");

  await tap("Layer settings");
  await page.getByRole("button", { name: /^Satellites\b/ }).click();
  await expectMenuAction(button("Satellite groups"));
  await tap("Close panel");

  await tap("About NoradTrack");
  await expectMenuAction(page.getByRole("link", { name: "NASA · ISS model" }));
});

test("search and pass highlights leave room for text and dividers", async ({ page }) => {
  const { tap, observe } = controls(page);
  await openTracker(page);

  async function checkDivider(selector: string) {
    const action = page.locator(selector).nth(1);
    await expectMenuAction(action);

    const clearance = await action.evaluate((button) => {
      const box = button.getBoundingClientRect();
      const row = button.parentElement!;
      const bounds = row.getBoundingClientRect();
      return Math.min(box.top - bounds.top - row.clientTop, bounds.bottom - box.bottom);
    });

    expect(clearance).toBeGreaterThanOrEqual(3);
  }

  await tap("Find a satellite");
  await checkDivider(".result > button:first-child");
  await tap("Close panel");

  await observe();
  await tap("Tonight");
  await expectMenuAction(page.locator(".site-pick"));
  await expectMenuAction(page.locator(".next-up"));

  // The Starlink status above the ranked passes disappears when predictions finish.
  await expect(page.locator(".planner [role=status]")).toHaveCount(0);
  await checkDivider(".forecast-entry > .pass");

  await tap("Next 24 hours");
  await expect(page.getByLabel("Possible sightings only")).toBeVisible();
  await expect(page.locator(".planner [role=status]")).toHaveCount(0);
  await checkDivider(".forecast-entry > .pass");
});

test("selection controls stay anchored across views and pass previews", async ({ page, browserName }) => {
  const { tap, observe, reachable, mobile } = controls(page);
  await openTracker(page);
  const card = page.getByRole("region", { name: "Selected satellite" });
  const row = card.locator(".selection-row");

  function gapToTimeline() {
    // Measure the controls themselves. The card stays anchored even when its contents shift.
    return row.evaluate((element) => {
      const timeline = document.querySelector("footer")!.getBoundingClientRect();
      return timeline.top - element.getBoundingClientRect().bottom;
    });
  }

  const globeGap = await gapToTimeline();

  async function checkCard() {
    await expect(card).toHaveCount(1);
    await expect(row.locator(".object-text")).toHaveText("ISS");
    await expect(row.getByRole("button", { name: "Toggle favorite" })).toBeVisible();
    await expect(row.getByRole("button", { name: "Clear selection" })).toBeVisible();
    await reachable(".summary button");
    expect(await gapToTimeline()).toBeCloseTo(globeGap, 0);

    const centers = await row.locator("button").evaluateAll((buttons) =>
      buttons.map((button) => {
        const rect = button.getBoundingClientRect();
        return rect.y + rect.height / 2;
      }),
    );
    expect(Math.max(...centers) - Math.min(...centers)).toBeLessThan(1);
  }

  await checkCard();
  await tap("Map");
  await checkCard();
  await tap("Ride");
  await checkCard();
  await observe();
  if (mobile) await page.setViewportSize({ width: 375, height: 667 });

  const forecast = card.locator(".opportunity-action");
  await expect(forecast).toBeVisible();
  await checkCard();

  // WebKit on macOS uses Option+Tab to include buttons in keyboard navigation.
  const macWebKit = browserName === "webkit" && process.platform === "darwin";
  await forecast.press(macWebKit ? "Alt+Tab" : "Tab");
  await expect(row.locator(".quick")).toBeFocused();

  await forecast.click();
  await expect(card.getByRole("button", { name: "Follow satellite" })).toBeVisible();
  if (mobile) await page.setViewportSize({ width: 568, height: 320 });
  await checkCard();

  await tap("Radar");
  await expect(page.locator(".radar-strip")).toBeVisible();
  await expect(card.locator(".pass-back")).toHaveCount(0);
  await checkCard();

  if (mobile) {
    for (const size of [landscape, { width: 491, height: 320 }, { width: 768, height: 1024 }]) {
      await page.setViewportSize(size);
      await checkCard();
      await reachable(".radar-filter button, .radar-strip button:visible");
    }
  }

  await tap("Toggle favorite");
  await expect(card.getByRole("button", { name: "Toggle favorite" })).toHaveAttribute("aria-pressed", "true");
  await row.locator(".quick").click();
  await expect(page.getByRole("heading", { name: "Satellite", exact: true })).toBeVisible();
  await tap("Close panel");
  await tap("Clear selection");
  await expect(card).toHaveCount(0);
  await expect(page.locator(".radar-strip")).toBeVisible();
});

test("Map keeps its camera in the toolbar and its off-screen actions beside the name", async ({ page }) => {
  const { tap, button, reachable } = controls(page);
  await page.setViewportSize(laptop);
  await openMap(page);
  const card = page.locator(".summary");
  const initial = (await card.boundingBox())!;

  await page.mouse.dblclick(683, 540);
  await page.clock.setFixedTime(new Date("2026-12-19T20:05:01Z"));
  const center = button("Center selected satellite");
  await expect(center).toBeVisible();
  await expect(page.locator("header").getByRole("button", { name: "Fit Earth" })).toBeVisible();
  await expect(card).toContainText("Out of view");
  expect(await card.boundingBox()).toEqual(initial);
  await reachable(".summary button, .camera-actions button:visible");
  const actions = await card
    .locator(".icon")
    .evaluateAll((buttons) => buttons.map((b) => b.getBoundingClientRect().top));
  expect(actions).toHaveLength(3);
  expect(new Set(actions).size).toBe(1);

  await tap("Center selected satellite");
  await page.clock.setFixedTime(new Date("2026-12-19T20:05:02Z"));
  await expect(center).toBeHidden();
  await expect(card).toContainText("km/s");
});

test("compact toolbars distribute the available space without uneven button gaps", async ({ page }) => {
  const { tap, reachable } = controls(page);
  await openMap(page, pausedOrbit(29349, "Map"));
  const title = page.locator(".summary .object-text");
  await expect(title).toHaveText("KOREASAT 5 (MUGUNGWHA 5)");

  for (const width of [320, 375, 390, 530, 531, 690, 768, 830]) {
    await page.setViewportSize({ width, height: 844 });
    await reachable(".actions button:visible, .head-tools button:visible, .summary button");
    const gaps = await page.locator(".actions button:visible, .head-tools button:visible").evaluateAll((buttons) => {
      const boxes = buttons.map((b) => b.getBoundingClientRect()).sort((a, b) => a.left - b.left);
      return boxes.slice(1).map((box, i) => box.left - boxes[i]!.right);
    });
    expect(Math.min(...gaps), String(width)).toBeGreaterThanOrEqual(4);
    expect(Math.max(...gaps) - Math.min(...gaps), String(width)).toBeLessThan(1);
    const card = (await page.locator(".summary").boundingBox())!;
    const timeline = (await page.locator("footer").boundingBox())!;
    expect(timeline.y - card.y - card.height).toBeCloseTo(8, 0);
  }

  await tap("Globe");
  const tour = page.locator("header").getByRole("button", { name: "Cinematic tour" });
  const webgl = await page
    .locator("canvas.surface")
    .evaluate((canvas: HTMLCanvasElement) => !!canvas.getContext("webgl2"));
  if (webgl) {
    await tour.click();
    await tap("Exit cinematic tour");
    await tap("Ride");
    await expect(tour).toBeVisible();
    await expect(page.getByRole("button", { name: "Fit Earth" })).toHaveCount(0);
  } else await expect(tour).toBeHidden();
});

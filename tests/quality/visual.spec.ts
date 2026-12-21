import { readFileSync } from "node:fs";
import { expect } from "@playwright/test";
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

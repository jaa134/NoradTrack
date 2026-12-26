import AxeBuilder from "@axe-core/playwright";
import { expect } from "@playwright/test";
import { controls, openTracker, test } from "../e2e/explorer";

for (const [name, width, height] of [
  ["desktop", 1360, 860],
  ["phone", 390, 844],
] as const) {
  test(name + " accessibility", async ({ page }) => {
    await page.setViewportSize({ width, height });
    await openTracker(page);
    const { tap, observe } = controls(page);

    async function scan(state: string) {
      const { violations } = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
        .analyze();

      expect
        .soft(
          violations.map(({ id, nodes }) => ({
            id,
            targets: nodes.slice(0, 4).map((n) => [n.target, n.failureSummary]),
          })),
          state,
        )
        .toEqual([]);
    }

    await scan("Globe");
    await tap("Layer settings");
    await tap("Orbital overlays");
    await scan("Layer settings");
    await tap("Close panel");
    await tap("Choose observation location");
    await scan("Observer");
    await tap("Close panel");
    await observe();
    await tap("Tonight");
    await expect(page.locator(".sky-pick")).toBeVisible();
    await expect(page.locator(".drawer-body [role=status]")).toHaveCount(0);
    await page.getByText("What counts as a sighting?").click();
    await scan("Tonight");
    await tap("Preview");
    await tap("Chart");

    async function scanPlot(selector: string, label: string) {
      const plot = page.locator(selector);
      // Horizon and Chart share a canvas. Let the active view measure its
      // first frame and advance the fixed clock past the new input listener.
      await expect(plot).toHaveAttribute("width", String(width));
      await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));
      await page.clock.setFixedTime(new Date(await page.evaluate(() => Date.now() + 1000)));
      await plot.press("Equal");
      await expect(page.locator(".plot-reset")).toBeVisible();
      await scan(label);
    }

    await scanPlot(".sky-surface", "Pass chart");
    await tap("Radar");
    await expect(page.locator(".radar-pass:visible").first()).toBeVisible();
    await scanPlot(".radar-scope canvas", "Radar");
  });
}

import { expect, test as base, type Page } from "@playwright/test";
import { join } from "node:path";
import type { PropagationReply } from "../../app/types/workers";

declare global {
  interface Window {
    lastFrame?: {
      id: number;
      count: number;
      bytes: number;
      velocity: boolean;
      radar: boolean;
      detail: boolean;
    };

    firstFrameMs?: number;
  }
}

export const offline = process.env.TRACKER_URL?.startsWith("file:") ?? false;

export const test = base.extend({
  page: async ({ page }, use) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.stack ?? error.message));
    await page.clock.setFixedTime(new Date("2026-12-19T20:05:00Z"));

    // Observe the public worker boundary without retaining frame buffers or reading Vue state.
    await page.addInitScript(() => {
      window.Worker = class extends Worker {
        constructor(...args: ConstructorParameters<typeof Worker>) {
          super(...args);

          this.addEventListener("message", ({ data }: MessageEvent<PropagationReply>) => {
            if (data?.type !== "frame") return;
            const { id, count, points, velocity, contacts, detail } = data.result;

            window.lastFrame = {
              id,
              count,
              bytes: points.byteLength,
              velocity: !!velocity,
              radar: !!contacts,
              detail: !!detail,
            };

            if (count && detail) window.firstFrameMs ??= performance.now();
          });
        }
      };
    });

    await use(page);
    expect(errors, "Uncaught exceptions in the explorer").toEqual([]);
  },
});

export function pausedOrbit(id: number, view: "Ride" | "Globe" | "Map" = "Ride") {
  return `?view=${view}&sat=${id}&at=2026-12-20T05:40:40.000Z`;
}

export async function openTracker(page: Page, url = "") {
  await page.goto(url, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.lastFrame?.detail, undefined, { timeout: 25000 });
  await expect(page.locator("main")).toBeVisible();
}

export function controls(page: Page) {
  const mobile = !!test.info().project.use.isMobile;
  const viewport = page.viewportSize()!;

  const button = (name: string) => {
    if (name === "Layer settings")
      return page
        .getByRole("button", { name: /^Layers$|^Layer settings$/ })
        .filter({ visible: true })
        .first();
    if (name === "Choose observation location")
      return page
        .getByRole("button", { name: /^Set location$|^Choose observation location$/ })
        .filter({ visible: true })
        .first();
    if (
      ["Expand timeline", "All satellites", "Orbital overlays", "Tonight", "Reset zoom", "Back to forecasts"].includes(
        name,
      )
    )
      return page.getByRole("button", { name: new RegExp("^" + name + "(?:\\s|$)") }).first();
    return page.getByRole("button", { name, exact: true }).first();
  };

  const tap = (name: string) => (mobile ? button(name).tap() : button(name).click());

  async function observe() {
    await tap("Sky");
    await page.getByLabel("Latitude").fill("39.75");
    await page.getByLabel("Longitude").fill("-105");
    await tap("Set coordinates");
    await expect(page.getByRole("group", { name: "Sky view" })).toBeVisible();
    await page.waitForFunction(() => window.lastFrame?.count === 1 && window.lastFrame.detail);
    expect(await page.evaluate(() => window.lastFrame!.bytes)).toBe(12);
  }

  async function reachable(selector: string) {
    const items = page.locator(selector);
    await expect(items.first()).toBeVisible();

    await expect
      .poll(
        () =>
          items.evaluateAll((elements) =>
            elements
              .filter((item) => {
                const box = item.getBoundingClientRect();
                const target = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
                return !box.width || !box.height || !item.contains(target);
              })
              .map((item) => item.getAttribute("aria-label") || item.textContent?.trim()),
          ),
        { message: "Covered controls in " + selector },
      )
      .toEqual([]);
  }

  async function capture(label: string) {
    await expect
      .poll(
        () =>
          page.evaluate(() =>
            [...document.querySelectorAll("button,footer,aside")]
              .filter((e) => {
                if (e.closest(".drawer-body") || !e.clientWidth || getComputedStyle(e).visibility !== "visible")
                  return false;
                const rect = e.getBoundingClientRect();
                return rect.x < -1 || rect.right > innerWidth + 1 || rect.bottom > innerHeight + 1;
              })
              .map((e) => e.getAttribute("aria-label") || e.className),
          ),
        { message: label + " overflow" },
      )
      .toEqual([]);

    if (process.env.SHOTS) {
      await page.screenshot({ path: join(process.env.SHOTS, (mobile ? "phone-" : "desktop-") + label + ".png") });
    }
  }

  return { mobile, viewport, button, tap, observe, reachable, capture };
}

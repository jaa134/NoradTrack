import { defineConfig } from "@playwright/test";

const url = process.env.TRACKER_URL;
const baseURL = url || "http://127.0.0.1:4173/";
const preview = "npm run preview -- --port 4173 --strictPort";

const viewport = { width: 1360, height: 860 };

const desktop = {
  viewport,
  launchOptions: {
    args: ["--disable-gpu", "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"],
  },
};

export default defineConfig({
  testDir: "./tests",
  snapshotPathTemplate: "{testDir}/quality/snapshots/{platform}/{arg}{ext}",
  updateSnapshots: "none",
  forbidOnly: !!process.env.CI,
  // The browsers share a software GPU on CI machines.
  workers: 1,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL,
    browserName: "chromium",
    timezoneId: "America/Denver",
    locale: "en-US",
    contextOptions: { reducedMotion: "reduce" },
    actionTimeout: 15_000,
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
  },
  webServer: url
    ? undefined
    : {
        command: process.env.PLAYWRIGHT_SKIP_BUILD === "1" ? preview : "npm run build && " + preview,
        url: baseURL,
        timeout: 180_000,
        reuseExistingServer: false,
      },
  projects: [
    { name: "chromium", testMatch: /e2e\/.*\.spec\.ts/, use: desktop },
    {
      name: "mobile",
      testMatch: /e2e\/.*\.spec\.ts/,
      use: { ...desktop, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
    },
    ...(["firefox", "webkit"] as const).map((browserName) => ({
      name: browserName,
      testMatch: /e2e\/(explorer|history|observing)\.spec\.ts/,
      use: { browserName, viewport },
    })),
    ...["visual", "accessibility", "performance"].map((name) => ({
      name,
      testMatch: "**/quality/" + name + ".spec.ts",
      use: desktop,
    })),
  ],
});

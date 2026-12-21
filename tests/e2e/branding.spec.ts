import { expect } from "@playwright/test";
import { offline, test } from "./explorer";

test.use({ javaScriptEnabled: false });

test("the static page exposes the sharing card and install icons without running Nuxt", async ({ page }) => {
  test.skip(offline, "Metadata is served with the hosted build");
  await page.goto("/?sat=25544&view=Sky");
  const card = new URL("https://noradtrack.jacob-alspaw.com/social-card.jpg");
  await expect(page.locator('meta[property="og:image"]')).toHaveAttribute("content", card.href);
  await expect(page.locator('meta[name="twitter:image"]')).toHaveAttribute("content", card.href);
  await expect(page.locator('meta[name="twitter:card"]')).toHaveAttribute("content", "summary_large_image");
  await expect(page.locator('link[rel="icon"][type="image/svg+xml"]')).toHaveAttribute("href", "/favicon.svg");
  await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveAttribute("href", "/apple-touch-icon.png");
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute("href", "/site.webmanifest");

  const response = await page.request.get("/site.webmanifest");
  const manifest = await response.json();
  expect(manifest).toMatchObject({ name: "NoradTrack", start_url: "/", display: "standalone" });

  expect(manifest.icons).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ sizes: "192x192", purpose: "any" }),
      expect.objectContaining({ sizes: "512x512", purpose: "any" }),
      expect.objectContaining({ sizes: "512x512", purpose: "maskable" }),
    ]),
  );

  for (const { src, sizes } of [
    ...manifest.icons,
    { src: "/apple-touch-icon.png", sizes: "180x180" },
    { src: card.pathname, sizes: "1200x630" },
  ]) {
    const size = await page.evaluate(async (url: string) => {
      const image = new Image();
      image.src = url;
      await image.decode();
      return image.naturalWidth + "x" + image.naturalHeight;
    }, src);
    expect(size, src).toBe(sizes);
  }
});

const siteUrl = "https://noradtrack.jacob-alspaw.com/";
const title = "NoradTrack · Satellite explorer";
const description = "Track satellites in real time, preview their paths and find out when and where to look tonight.";
const shareImage = siteUrl + "social-card.jpg";
const imageAlt = "NoradTrack — Live satellite tracking. Glowing satellite paths cross Earth above Europe at dusk.";

export default defineNuxtConfig({
  compatibilityDate: "2025-12-01",
  ssr: false,
  spaLoadingTemplate: "./spa-loading-template.html",
  devtools: { enabled: false },
  modules: ["@pinia/nuxt"],
  css: ["ol/ol.css", "~/assets/css/main.css"],
  app: {
    head: {
      htmlAttrs: { lang: "en" },
      title,
      viewport: "width=device-width,initial-scale=1,viewport-fit=cover",
      meta: [
        { name: "theme-color", content: "#060d16" },
        { name: "description", content: description },
        { name: "application-name", content: "NoradTrack" },
        { name: "mobile-web-app-capable", content: "yes" },
        { name: "apple-mobile-web-app-capable", content: "yes" },
        { name: "apple-mobile-web-app-title", content: "NoradTrack" },
        { name: "apple-mobile-web-app-status-bar-style", content: "black-translucent" },
        { property: "og:type", content: "website" },
        { property: "og:site_name", content: "NoradTrack" },
        { property: "og:title", content: title },
        { property: "og:description", content: description },
        { property: "og:url", content: siteUrl },
        { property: "og:image", content: shareImage },
        { property: "og:image:type", content: "image/jpeg" },
        { property: "og:image:width", content: "1200" },
        { property: "og:image:height", content: "630" },
        { property: "og:image:alt", content: imageAlt },
        { name: "twitter:card", content: "summary_large_image" },
        { name: "twitter:title", content: title },
        { name: "twitter:description", content: description },
        { name: "twitter:image", content: shareImage },
        { name: "twitter:image:alt", content: imageAlt },
      ],
      link: [
        { rel: "canonical", href: siteUrl },
        { rel: "icon", href: "/favicon.ico", sizes: "16x16 32x32 48x48" },
        { rel: "icon", href: "/icons/favicon-16x16.png", type: "image/png", sizes: "16x16" },
        { rel: "icon", href: "/icons/favicon-32x32.png", type: "image/png", sizes: "32x32" },
        { rel: "icon", href: "/favicon.svg", type: "image/svg+xml", sizes: "any" },
        { rel: "apple-touch-icon", href: "/apple-touch-icon.png", sizes: "180x180" },
        { rel: "manifest", href: "/site.webmanifest" },
      ],
    },
  },
  vite: { worker: { format: "es" } },
  typescript: {
    tsConfig: {
      compilerOptions: { noImplicitReturns: true, noFallthroughCasesInSwitch: true, noImplicitOverride: true },
    },
  },
  postcss: { plugins: { "postcss-custom-media": {} } },
  hooks: {
    // Nuxt still supplies the old CSS option when preparing Vite's client and server.
    "vite:extendConfig"(config) {
      if (config.css?.devSourcemap === undefined) return;
      const css = config.css.devSourcemap;
      delete config.css.devSourcemap;
      const maps = config.dev?.sourcemap;
      if (typeof maps !== "boolean") Object.assign(config, { dev: { ...config.dev, sourcemap: { css, ...maps } } });
    },
  },
  // Let the static prerenderer tree-shake the h3 re-exports from Nuxt.
  nitro: { externals: { inline: ["h3"] } },
  telemetry: false,
});

export default defineNuxtConfig({
  compatibilityDate: "2025-12-01",
  ssr: false,
  devtools: { enabled: false },
  modules: ["@pinia/nuxt"],
  css: ["ol/ol.css", "~/assets/css/main.css"],
  app: {
    head: {
      htmlAttrs: { lang: "en" },
      title: "NoradTrack · Satellite explorer",
      viewport: "width=device-width,initial-scale=1,viewport-fit=cover",
      meta: [
        { name: "theme-color", content: "#060d16" },
        {
          name: "description",
          content: "Explore satellites in orbit and plan your next sighting from anywhere on Earth.",
        },
      ],
      link: [{ rel: "icon", href: "/orbit.svg", type: "image/svg+xml" }],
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

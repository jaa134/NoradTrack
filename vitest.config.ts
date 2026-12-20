import vue from "@vitejs/plugin-vue";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [vue()],
  test: {
    include: ["tests/{unit,components}/**/*.test.ts"],
    coverage: {
      provider: "v8",
      include: ["app/**/*.ts"],
      thresholds: {
        statements: 70,
        branches: 60,
        functions: 80,
        lines: 72,
        "app/{workers,tracking}/**/*.ts": { statements: 88, branches: 75, functions: 90, lines: 90 },
      },
      reporter: ["text", "html"],
    },
  },
});

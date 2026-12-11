import { defineConfig } from "vitest/config";

// Pure logic only (utils/). Component and Nuxt-runtime tests would need @nuxt/test-utils.
export default defineConfig({
  test: { environment: "node", include: ["app/**/*.spec.ts"] },
});

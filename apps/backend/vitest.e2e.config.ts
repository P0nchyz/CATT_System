import { defineConfig } from "vitest/config";
import base from "./vitest.config.js";

// Requires the test DB: `pnpm infra:test:up`
const TEST_DATABASE_URL =
  "postgresql://CATT_System:CATT_System_test@localhost:5433/CATT_System_test";
// globalSetup runs in this process and shells out to prisma, so set it here too.
process.env.DATABASE_URL = TEST_DATABASE_URL;

export default defineConfig({
  plugins: base.plugins,
  test: {
    globals: true,
    environment: "node",
    include: ["test/**/*.e2e-spec.ts"],
    env: {
      DATABASE_URL: TEST_DATABASE_URL,
      LOG_LEVEL: "silent",
      DEMO_CLOCK: "true",
      ALTCHA_COST: "100", // keep captcha solving instant in tests
      S3_ENDPOINT: "http://localhost:8334",
      S3_BUCKET: "catt-test",
      S3_ACCESS_KEY_ID: "CATT_System_test",
      S3_SECRET_ACCESS_KEY: "CATT_System_test_secret",
    },
    globalSetup: ["./test/global-setup.ts"],
    fileParallelism: false,
  },
});

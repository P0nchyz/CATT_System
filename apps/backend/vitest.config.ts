import swc from "unplugin-swc";
import { defineConfig } from "vitest/config";

// SWC is required instead of esbuild: Nest's DI relies on
// emitDecoratorMetadata, which esbuild does not support.
const plugins = [
  swc.vite({
    module: { type: "es6" },
    jsc: {
      target: "es2024",
      parser: { syntax: "typescript", decorators: true },
      transform: { legacyDecorator: true, decoratorMetadata: true },
    },
  }),
];

export default defineConfig({
  plugins,
  test: {
    globals: true,
    environment: "node",
    include: ["src/**/*.spec.ts"],
    coverage: { provider: "v8", include: ["src/**/*.ts"], exclude: ["src/generated/**"] },
  },
});

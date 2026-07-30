import { defineConfig } from "tsup";

export default defineConfig({
  entry: ["src/index.ts", "src/cli.ts", "src/worker-main.ts"],
  format: ["esm", "cjs"],
  dts: { entry: "src/index.ts" },
  clean: true,
  sourcemap: false,
  target: "es2021",
  splitting: false,
  // import.meta.url is load-bearing (the worker resolves its own path and
  // detects direct execution), so the CJS build needs it polyfilled.
  shims: true,
});

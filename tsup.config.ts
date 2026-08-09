import { readFileSync } from "node:fs";
import { defineConfig } from "tsup";

// The CLI printed a hardcoded 0.1.0 on a 0.2.0 package, in the published
// tarball, because a version literal was typed into the source. One source of
// truth, inlined at build time, so the two can no longer disagree.
const { version } = JSON.parse(readFileSync(new URL("package.json", import.meta.url), "utf8")) as { version: string };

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
  define: { __PKG_VERSION__: JSON.stringify(version) },
});

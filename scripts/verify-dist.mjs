// What ships has to agree with what the manifest says.
//
//   node scripts/verify-dist.mjs
//
// The published 0.2.0 tarball contained a CLI that printed 0.1.0, because the
// version was a literal typed into the source. No test could see it: the suite
// imports `src`, and the number only reaches a user through the built binary.
// So this runs the built binary and asks it.

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));

const failures = [];
const ok = (what) => console.log(`  ok    ${what}`);
const bad = (what, detail) => {
  failures.push(what);
  console.log(`  FAIL  ${what}\n        ${detail}`);
};

const cli = (args) =>
  execFileSync("node", [join(root, "dist/cli.js"), ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });

console.log(`checking the built artifacts of ${pkg.name}@${pkg.version}\n`);

try {
  const reported = cli(["--version"]).trim();
  if (reported === pkg.version) ok(`the CLI reports ${reported}`);
  else bad("the CLI reports the manifest's version", `manifest says ${pkg.version}, the binary says ${reported}`);
} catch (err) {
  bad("the CLI runs at all", err.message);
}

try {
  const listed = cli(["--list"]);
  if (listed.trim().length === 0) throw new Error("--list printed nothing");
  ok(`--list runs and names ${listed.trim().split("\n").length} lines of subjects`);
} catch (err) {
  bad("--list runs", err.message);
}

// A piped run must carry no color escapes. The rule is tty-only and it has
// never had a test, and a report full of escape codes is a broken report.
try {
  const piped = cli(["--list"]);
  // eslint-disable-next-line no-control-regex
  const escapes = piped.match(/\u001b\[/g)?.length ?? 0;
  if (escapes === 0) ok("piped output carries no color escapes");
  else bad("piped output carries no color escapes", `${escapes} escape sequences in a pipe`);
} catch (err) {
  bad("piped output check", err.message);
}

for (const entry of ["dist/index.js", "dist/index.cjs"]) {
  try {
    const mod = entry.endsWith(".cjs")
      ? (await import("node:module")).createRequire(import.meta.url)(join(root, entry))
      : await import(join(root, entry));
    if (typeof mod.defineSubject !== "function") throw new Error("defineSubject is not exported");
    ok(`${entry} loads and exports defineSubject`);
  } catch (err) {
    bad(`${entry} loads`, err.message);
  }
}

console.log(
  failures.length === 0
    ? "\nthe built artifacts agree with the manifest. Safe to publish."
    : `\n${failures.length} check(s) failed. Do not publish this build.`,
);
process.exit(failures.length === 0 ? 0 : 1);

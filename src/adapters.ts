// Adapters for the popular npm diff implementations.
//
// Every one is loaded dynamically and skipped if it is not installed, so the
// harness runs with any subset present. It must not force you to install seven
// packages to measure one, and it must not pin versions, because the thing
// being measured is whatever you actually have.
//
// Adapters are thin by rule: call each library the way its README says and
// record what comes back, with no normalization and no repair. A harness that
// quietly fixes up a subject's answer is measuring itself.
//
// The counters are the exception to "thin", and they are not optional. These
// libraries emit five incompatible shapes for the same idea, and a uniform
// "count the top-level entries" scored a four-change mirror patch as one
// operation in the audit that led to this tool. Each format gets an extractor
// that has been checked against real output.

import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import type { PatchFormat, Subject } from "./types.js";

const require = createRequire(import.meta.url);

/**
 * Resolve an installed package's version.
 *
 * `require("<pkg>/package.json")` fails for any package whose `exports` map
 * does not expose it, which is most modern ones, so this falls back to
 * resolving the entry point and walking up, then to scanning node_modules for
 * the pure-ESM packages that `require.resolve` cannot see at all. Reporting a
 * package without its version in a comparison table is a real loss: the point
 * of a regenerable table is seeing what changed since last time.
 */
function versionOf(pkg: string): string | undefined {
  try {
    return (require(`${pkg}/package.json`) as { version: string }).version;
  } catch {
    /* exports map hides it; fall through */
  }
  try {
    let dir = dirname(require.resolve(pkg));
    for (let i = 0; i < 12; i++) {
      const candidate = join(dir, "package.json");
      if (existsSync(candidate)) {
        const parsed = JSON.parse(readFileSync(candidate, "utf8")) as { name?: string; version?: string };
        if (parsed.name === pkg) return parsed.version;
      }
      const parent = dirname(dir);
      if (parent === dir) break;
      dir = parent;
    }
  } catch {
    /* pure-ESM packages land here */
  }
  try {
    let dir = process.cwd();
    for (let i = 0; i < 12; i++) {
      const candidate = join(dir, "node_modules", pkg, "package.json");
      if (existsSync(candidate)) {
        const parsed = JSON.parse(readFileSync(candidate, "utf8")) as { version?: string };
        if (parsed.version) return parsed.version;
      }
      const parent = dirname(dir);
      if (parent === dir) break;
      dir = parent;
    }
  } catch {
    /* give up: the table shows the name without a version */
  }
  return undefined;
}

function source(pkg: string): string {
  const v = versionOf(pkg);
  return v ? `${pkg}@${v}` : pkg;
}

// ------------------------------------------------------------- the counters

const isPlain = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === "object" && !Array.isArray(v);

/** Flat `[{op,path,...}]` formats. One entry is one operation. */
export const countFlat = (patch: unknown): number => (Array.isArray(patch) ? patch.length : 0);

/**
 * The three counters below walk their own stack rather than the call stack, and
 * that is the difference between measuring a subject and measuring this file.
 *
 * All three used to recurse. On the scaling suite, whose depth axis reaches
 * 8,192 nested levels, a subject that produced a perfectly good patch of that
 * depth then had it handed to a recursive counter, which overflowed, and the
 * report charged the overflow to the subject. `jsondiffpatch` was recorded as
 * failing the depth axis at 4,096 levels on that basis; measured with an
 * iterative counter it diffs a chain of 250,000 without complaint. The one
 * library in the field with no stack limit on that shape was the one this
 * harness singled out for having one.
 *
 * This is the failure a conformance harness exists to not commit. A subject can
 * be wrong and the report is doing its job; when the instrument is wrong the
 * report is worse than nothing, because it carries the harness's authority.
 */

/**
 * A patch shaped like the input, whose leaves are the changed values. Every
 * leaf is one change. `undefined` at the root means "no change"; an empty
 * object means the same thing and must also count as zero, which is why this
 * sums leaves rather than counting entries.
 */
export function countMirror(patch: unknown): number {
  if (!isPlain(patch)) return patch === undefined ? 0 : 1;
  let n = 0;
  const stack: Record<string, unknown>[] = [patch];
  while (stack.length > 0) {
    for (const v of Object.values(stack.pop()!)) {
      if (isPlain(v)) stack.push(v);
      else n += 1;
    }
  }
  return n;
}

/**
 * jsondiffpatch's delta. A leaf change is an ARRAY: `[new]` for an add,
 * `[old,new]` for a replace, `[old,0,0]` for a delete, `["",index,3]` for a
 * move. The `_t: "a"` key tags a node as an array and is not itself a change.
 */
export function countDelta(patch: unknown): number {
  if (Array.isArray(patch)) return 1;
  if (!isPlain(patch)) return 0;
  let n = 0;
  const stack: Record<string, unknown>[] = [patch];
  while (stack.length > 0) {
    for (const [k, v] of Object.entries(stack.pop()!)) {
      if (k === "_t") continue;
      if (Array.isArray(v)) n += 1;
      else if (isPlain(v)) stack.push(v);
    }
  }
  return n;
}

/** A tree of change nodes; a node without children is one change. */
export function countTree(patch: unknown): number {
  if (!Array.isArray(patch)) return 0;
  let n = 0;
  const stack: unknown[] = [...patch];
  while (stack.length > 0) {
    const changes = (stack.pop() as { changes?: unknown } | undefined)?.changes;
    if (Array.isArray(changes) && changes.length > 0) stack.push(...changes);
    else n += 1;
  }
  return n;
}

// -------------------------------------------------------------- the subjects

interface AdapterSpec {
  pkg: string;
  name?: string;
  format: PatchFormat;
  note?: string;
  count: (patch: unknown) => number;
  build: (mod: any) => (a: unknown, b: unknown) => unknown;
  buildApply?: (mod: any) => (patch: unknown, a: unknown) => unknown;
}

const SPECS: ReadonlyArray<AdapterSpec> = [
  {
    pkg: "fast-json-patch",
    format: "rfc6902",
    count: countFlat,
    note:
      "the most-downloaded diff in the field. Its ESM named exports are incomplete: `compare` is only " +
      "reachable through the default export, so importing it the documented way and recording a throw " +
      "would score a working library as broken.",
    build: (mod) => {
      const fn = mod.compare ?? mod.default?.compare;
      return (a, b) => fn(a, b) as unknown;
    },
    buildApply: (mod) => {
      const applyPatch = mod.applyPatch ?? mod.default?.applyPatch;
      const clone = mod.deepClone ?? mod.default?.deepClone;
      return (patch, a) => applyPatch(clone(a), patch).newDocument as unknown;
    },
  },
  {
    pkg: "just-diff",
    format: "flat-ops",
    count: countFlat,
    build: (mod) => {
      const fn = mod.diff ?? mod.default?.diff ?? mod.default;
      return (a, b) => fn(a, b) as unknown;
    },
  },
  {
    pkg: "deep-object-diff",
    format: "mirror",
    count: countMirror,
    note: "returns the changed shape rather than a list of operations, so it ships no applier",
    build: (mod) => {
      const fn = mod.diff ?? mod.default?.diff;
      return (a, b) => fn(a, b) as unknown;
    },
  },
  {
    pkg: "jsondiffpatch",
    format: "delta",
    count: countDelta,
    note:
      "the only subject with move detection out of the box: LCS over arrays of primitives with no " +
      "configuration, and over arrays of objects once you supply an objectHash",
    build: (mod) => {
      const fn = mod.diff ?? mod.default?.diff;
      return (a, b) => fn(a, b) as unknown;
    },
    buildApply: (mod) => {
      const fn = mod.patch ?? mod.default?.patch;
      const clone = (v: unknown) => (mod.clone ?? mod.default?.clone ?? structuredClone)(v);
      return (patch, a) => fn(clone(a), patch) as unknown;
    },
  },
  {
    pkg: "microdiff",
    format: "flat-ops",
    count: countFlat,
    note: "the only subject that survives a cyclic input; its open issue on Map/Set support is #38",
    build: (mod) => {
      const fn = mod.default ?? mod;
      return (a, b) => fn(a as object, b as object) as unknown;
    },
  },
  {
    pkg: "json-diff-ts",
    format: "changes-tree",
    count: countTree,
    build: (mod) => {
      const fn = mod.diff ?? mod.default?.diff;
      return (a, b) => fn(a, b) as unknown;
    },
    buildApply: (mod) => {
      const fn = mod.applyChangeset ?? mod.default?.applyChangeset;
      return (patch, a) => fn(structuredClone(a), patch) as unknown;
    },
  },
  {
    pkg: "rfc6902",
    format: "rfc6902",
    count: countFlat,
    note: "the most actively maintained subject, and the only one whose whole purpose is the RFC",
    build: (mod) => {
      const fn = mod.createPatch ?? mod.default?.createPatch;
      return (a, b) => fn(a, b) as unknown;
    },
    buildApply: (mod) => {
      const fn = mod.applyPatch ?? mod.default?.applyPatch;
      return (patch, a) => {
        const copy = structuredClone(a);
        fn(copy, patch);
        return copy;
      };
    },
  },
];

/**
 * Load every built-in adapter whose package resolves. Missing packages are
 * skipped; `missing` reports them so a CLI can say what it did not measure,
 * because a report that hides its own gaps is worse than no report.
 */
export async function builtinSubjects(): Promise<{ subjects: Subject[]; missing: string[] }> {
  const subjects: Subject[] = [];
  const missing: string[] = [];

  for (const spec of SPECS) {
    let mod: unknown;
    try {
      mod = await import(spec.pkg);
    } catch {
      if (!missing.includes(spec.pkg)) missing.push(spec.pkg);
      continue;
    }
    let run: (a: unknown, b: unknown) => unknown;
    let apply: ((patch: unknown, a: unknown) => unknown) | undefined;
    try {
      run = spec.build(mod);
      if (typeof run !== "function") throw new Error("adapter did not resolve to a function");
      apply = spec.buildApply?.(mod);
      if (apply !== undefined && typeof apply !== "function") apply = undefined;
    } catch {
      if (!missing.includes(spec.pkg)) missing.push(spec.pkg);
      continue;
    }
    subjects.push({
      name: spec.name ?? spec.pkg,
      format: spec.format,
      run,
      count: spec.count,
      source: source(spec.pkg),
      ...(apply ? { apply } : {}),
      ...(spec.note ? { note: spec.note } : {}),
    });
  }

  return { subjects, missing };
}

/** Wrap your own implementation to put it under the same probes. */
export function defineSubject(subject: Subject): Subject {
  return subject;
}

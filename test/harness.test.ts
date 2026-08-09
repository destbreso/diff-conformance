// The harness is tested against synthetic subjects whose behaviour is known in
// advance, not against the real libraries. Asserting what microdiff does today
// would make this suite a change detector for someone else's release notes; the
// question here is whether the harness reports correctly when handed a subject
// that misses, lies, refuses, or answers perfectly.
//
// Two of these tests exist because the instrument was wrong first, and both
// failures were the same shape: a scoring rule that rewarded saying nothing.

import { describe, expect, it } from "vitest";

import {
  countDelta,
  countFlat,
  countMirror,
  countTree,
  defineSubject,
  equals,
  fitExponent,
  reportDetection,
  reportFalsePositives,
  reportMoves,
  reportWrongAnswers,
  errorRates,
  runDetection,
  runFalsePositives,
  runMoves,
  runRoundTrip,
  runScaling,
  CHANGE_PROBES,
  IDENTITY_PROBES,
  MOVE_PROBES,
} from "../src/index.js";
import type { Subject } from "../src/index.js";

/** A subject that always reports exactly one change, whatever it is handed. */
const alwaysChanged: Subject = defineSubject({
  name: "always-changed",
  format: "flat-ops",
  run: () => [{ op: "replace", path: "/v" }],
  count: countFlat,
});

/** A subject that never reports anything. */
const alwaysSilent: Subject = defineSubject({
  name: "always-silent",
  format: "flat-ops",
  run: () => [],
  count: countFlat,
});

/** A subject that refuses everything. */
const refuses: Subject = defineSubject({
  name: "refuses",
  format: "flat-ops",
  run: () => {
    throw new TypeError("not supported");
  },
  count: countFlat,
});

/** A correct-enough subject: reports iff the values are structurally unequal. */
const honest: Subject = defineSubject({
  name: "honest",
  format: "flat-ops",
  run: (a, b) => {
    // Refuses what it cannot compare rather than guessing. Guessing "changed"
    // would make it a false positive on every cyclic value, which is the exact
    // behaviour the false-positive suite exists to catch.
    return equals(a, b) ? [] : [{ op: "replace", path: "" }];
  },
  count: countFlat,
});

describe("detection", () => {
  it("counts a silent subject as missing every probe", () => {
    const r = runDetection(alwaysSilent);
    expect(r.misses).toBe(r.total);
    expect(r.total).toBe(CHANGE_PROBES.length);
  });

  it("records a refusal as its own outcome, never as a miss", () => {
    const r = runDetection(refuses);
    expect(r.misses).toBe(0);
    expect(r.findings.every((f) => f.verdict === "threw")).toBe(true);
  });

  it("lets an honest subject through", () => {
    const r = runDetection(honest);
    expect(r.misses).toBe(0);
  });

  it("carries the reason each pair differs into the result", () => {
    const r = runDetection(honest);
    expect(r.findings.every((f) => f.expectedToDiffer.length > 10)).toBe(true);
  });
});

describe("false positives", () => {
  // The whole point of the suite: a subject that always fires tops the
  // detection table and is worthless, and only this suite can say so.
  it("catches a subject that reports a change between equal values", () => {
    const r = runFalsePositives(alwaysChanged);
    expect(r.falsePositives).toBeGreaterThan(0);
    expect(r.falsePositives + r.findings.filter((f) => f.verdict === "threw").length).toBe(r.total);
  });

  it("passes a silent subject, which is the one place silence is right", () => {
    expect(runFalsePositives(alwaysSilent).falsePositives).toBe(0);
  });

  it("passes an honest subject", () => {
    expect(runFalsePositives(honest).falsePositives).toBe(0);
  });

  it("never hands a subject the same reference twice", () => {
    const seen: Array<[unknown, unknown]> = [];
    runFalsePositives(
      defineSubject({
        name: "spy",
        format: "flat-ops",
        run: (a, b) => {
          seen.push([a, b]);
          return [];
        },
        count: countFlat,
      }),
    );
    expect(seen).toHaveLength(IDENTITY_PROBES.length);
    expect(seen.every(([a, b]) => a !== b)).toBe(true);
  });

  it("refuses a probe that cannot test anything", () => {
    const shared = { a: 1 };
    expect(() =>
      runFalsePositives(honest, [{ id: "broken", about: "same reference", make: () => shared }]),
    ).toThrow(/same reference/);
  });
});

describe("moves", () => {
  // The instrument was wrong here first. Scoring `ops <= ideal` as minimal
  // meant a subject that reported NOTHING scored a perfect move, and six real
  // libraries collected a perfect score on reordered Sets by failing to see the
  // Sets at all.
  it("scores an empty patch as a miss, not as the smallest patch", () => {
    const r = runMoves(alwaysSilent);
    expect(r.minimal).toBe(0);
    expect(r.missed).toBe(r.total);
  });

  it("scores a one-operation patch as minimal", () => {
    const r = runMoves(alwaysChanged);
    expect(r.minimal).toBe(MOVE_PROBES.length);
    expect(r.missed).toBe(0);
  });

  it("separates positional from worse-than-positional", () => {
    const positional = defineSubject({
      name: "positional",
      format: "flat-ops",
      run: (_a, b) => ((b as { v: unknown[] }).v ?? []).map(() => ({ op: "replace" })),
      count: countFlat,
    });
    const verdicts = runMoves(positional).findings.map((f) => f.verdict);
    expect(verdicts).not.toContain("minimal");
    expect(verdicts).not.toContain("missed");
    expect(new Set(verdicts)).toEqual(new Set(["positional"]));
  });
});

describe("round trip", () => {
  it("skips a subject with no applier rather than failing it", () => {
    const r = runRoundTrip(honest);
    expect(r.skipped).toBe(true);
    expect(r.failures).toBe(0);
  });

  it("passes an applier that restores the right value", () => {
    const r = runRoundTrip(
      defineSubject({
        name: "replayer",
        format: "flat-ops",
        run: (_a, b) => [{ op: "replace", value: b }],
        count: countFlat,
        apply: (patch) => (patch as Array<{ value: unknown }>)[0]!.value,
      }),
    );
    expect(r.skipped).toBe(false);
    expect(r.failures).toBe(0);
    // One probe is cyclic, which `equals` refuses, so it is ungradable rather
    // than a failure of the applier.
    expect(r.total + r.ungradable).toBe(CHANGE_PROBES.length);
    expect(r.ungradable).toBe(1);
  });

  it("fails an applier that returns the wrong value", () => {
    const r = runRoundTrip(
      defineSubject({
        name: "liar",
        format: "flat-ops",
        run: () => [{ op: "replace" }],
        count: countFlat,
        apply: () => ({ nonsense: true }),
      }),
    );
    expect(r.failures).toBe(r.total);
  });

  it("excludes probes the subject already missed, so one bug is not counted twice", () => {
    const r = runRoundTrip(
      defineSubject({
        name: "half-blind",
        format: "flat-ops",
        run: (a, b) => (equalsSafely(a, b) ? [] : []),
        count: countFlat,
        apply: (_p, a) => a,
      }),
    );
    expect(r.total).toBe(0);
    expect(r.failures).toBe(0);
  });
});

function equalsSafely(a: unknown, b: unknown): boolean {
  try {
    return equals(a, b);
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// The counters. Each shape below is real output from the library named, which
// is the only reason to trust the extractor: a counter checked against an
// invented patch shape is checking nothing.
// ---------------------------------------------------------------------------

describe("operation counters", () => {
  it("counts a flat operation list", () => {
    expect(countFlat([{ op: "add" }, { op: "remove" }])).toBe(2);
    expect(countFlat([])).toBe(0);
  });

  it("counts the leaves of a mirror patch, not its top-level keys", () => {
    // deep-object-diff shape. Counting entries would score this 1.
    expect(countMirror({ a: { b: 1, c: 2 }, d: 3, e: { f: { g: 4 } } })).toBe(4);
    expect(countMirror({})).toBe(0);
    expect(countMirror(undefined)).toBe(0);
  });

  it("counts jsondiffpatch's delta, ignoring the array tag", () => {
    expect(countDelta({ v: { _t: "a", _0: ["", 39, 3] } })).toBe(1);
    expect(countDelta({ v: { _t: "a", 0: { id: [1, 2], n: ["x", "y"] } } })).toBe(2);
    expect(countDelta(undefined)).toBe(0);
  });

  it("counts a changes tree by its leaves", () => {
    expect(
      countTree([{ key: "v", changes: [{ key: "a" }, { key: "b", changes: [{ key: "c" }] }] }]),
    ).toBe(2);
    expect(countTree([{ type: "UPDATE", key: "v" }])).toBe(1);
    expect(countTree([])).toBe(0);
  });

  // The scaling suite's depth axis reaches 8,192 levels, so a patch of that
  // depth is an input this harness promises to grade. All three counters used
  // to recurse and threw `RangeError` on one, and the report charged the
  // overflow to the subject: `jsondiffpatch`, which diffs a chain of 250,000
  // nested objects without complaint, was recorded as failing the depth axis at
  // 4,096 levels on that basis.
  //
  // The depth here is far past the suite's own sizes on purpose. A counter that
  // survives exactly what ships would pass this test and fail the first caller
  // who passes a bigger `depthSizes`.
  it("grades a patch deeper than the call stack allows, on every shape", () => {
    const DEEP = 200_000;

    let mirror: Record<string, unknown> = { leaf: 1 };
    let delta: Record<string, unknown> = { leaf: ["before", "after"] };
    let tree: unknown[] = [{ key: "leaf" }];
    for (let i = 0; i < DEEP; i++) {
      mirror = { next: mirror };
      delta = { next: delta };
      tree = [{ key: `k${i}`, changes: tree }];
    }

    expect(countMirror(mirror)).toBe(1);
    expect(countDelta(delta)).toBe(1);
    expect(countTree(tree)).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// `equals` grades the round trip, so it is the one place the harness asserts a
// notion of sameness of its own. It has to be stricter than the subjects it
// judges, or it would pass a patch that restored an approximation.
// ---------------------------------------------------------------------------

describe("equals", () => {
  it("separates the types a JSON-model comparison collapses", () => {
    expect(equals(new Map([["k", 1]]), new Map([["k", 1]]))).toBe(true);
    expect(equals(new Map([["k", 1]]), new Map([["k", 2]]))).toBe(false);
    expect(equals(new Map([["k", 1]]), {})).toBe(false);
    expect(equals(new Set([1, 2]), new Set([1, 2]))).toBe(true);
    expect(equals(new Uint8Array([1]), new Int8Array([1]))).toBe(false);
    expect(equals(new Date(0), new Date(0))).toBe(true);
    expect(equals(new Date(0), 0)).toBe(false);
    expect(equals(/a/g, /a/g)).toBe(true);
    expect(equals(/a/g, /a/gi)).toBe(false);
  });

  it("follows the language on the numeric edge cases", () => {
    expect(equals(0, -0)).toBe(false);
    expect(equals(NaN, NaN)).toBe(true);
    expect(equals(1, 1n)).toBe(false);
  });

  it("distinguishes a missing key from an undefined one", () => {
    expect(equals({ v: undefined }, {})).toBe(false);
  });

  it("refuses a cyclic input rather than looping or lying", () => {
    const o: Record<string, unknown> = {};
    o.self = o;
    const p: Record<string, unknown> = {};
    p.self = p;
    expect(() => equals(o, p)).toThrow(RangeError);
  });
});

// ---------------------------------------------------------------------------
// Scaling. The sibling harness measured a memoizing subject at an exponent of
// 0.00 with a perfect fit, because the untimed warm-up filled its cache and the
// timed runs read it back. Fresh inputs per repetition are the fix, and this is
// the regression test for it.
// ---------------------------------------------------------------------------

describe("scaling", () => {
  it("fits a linear series at exponent 1", () => {
    const fit = fitExponent([
      { n: 10, ms: 1, ops: 1 },
      { n: 20, ms: 2, ops: 1 },
      { n: 40, ms: 4, ops: 1 },
      { n: 80, ms: 8, ops: 1 },
    ]);
    expect(fit.exponent).toBeCloseTo(1, 5);
    expect(fit.rSquared).toBeCloseTo(1, 5);
  });

  it("fits a quadratic series at exponent 2", () => {
    const fit = fitExponent([
      { n: 10, ms: 1, ops: 1 },
      { n: 20, ms: 4, ops: 1 },
      { n: 40, ms: 16, ops: 1 },
      { n: 80, ms: 64, ops: 1 },
    ]);
    expect(fit.exponent).toBeCloseTo(2, 5);
  });

  it("reports nothing rather than guessing from one point", () => {
    expect(fitExponent([{ n: 10, ms: 1, ops: 1 }]).exponent).toBeNaN();
  });

  it("does not let a subject memoize its way to a flat curve", () => {
    // This used to assert a fitted exponent over three sub-millisecond timing
    // samples, and it failed whenever the machine was busy: exponents of 0.36,
    // -0.36 and 0.43 observed under load, against a threshold of 0.5. A test a
    // background process can flip is not a test, and this one stood between the
    // package and a clean publish.
    //
    // So assert the property rather than its shadow on a clock. The property is
    // that every timed repetition gets an input the subject has never been
    // handed before, which is exactly what makes a memo useless here. That is a
    // statement about identities, and identities do not care how busy the CPU is.
    const seen = new Set<object>();
    let repeats = 0;
    const memo = new WeakMap<object, unknown>();
    const memoizing = defineSubject({
      name: "memoizing",
      format: "flat-ops",
      run: (a, b) => {
        // Keyed on object identity, exactly like the real library that caused this.
        if (typeof a === "object" && a !== null) {
          if (seen.has(a)) repeats++;
          seen.add(a);
        }
        const hit = memo.get(a as object);
        if (hit) return hit;
        const text = `${JSON.stringify(a) ?? ""}${JSON.stringify(b) ?? ""}`;
        let work = 0;
        for (let i = 0; i < text.length; i++) work += text.charCodeAt(i);
        const patch = [{ op: "replace", work }];
        memo.set(a as object, patch);
        return patch;
      },
      count: countFlat,
    });
    const width = runScaling(memoizing, { widthSizes: [200, 400, 800], depthSizes: [16, 32] }).series.find(
      (s) => s.axis === "width",
    )!;
    expect(width.points).toHaveLength(3);
    // Not one repetition saw the same object twice, so nothing the memo holds
    // was ever read back under the clock.
    expect(repeats).toBe(0);
    // And the subject really was driven many times over, so the zero above
    // means "always fresh" rather than "never ran".
    expect(seen.size).toBeGreaterThan(width.points.length);
  });

  it("records where a subject stopped working instead of dropping the axis", () => {
    const brittle = defineSubject({
      name: "brittle",
      format: "flat-ops",
      run: (a) => {
        const depth = (JSON.stringify(a) ?? "").length;
        if (depth > 400) throw new RangeError("Maximum call stack size exceeded");
        return [{ op: "replace" }];
      },
      count: countFlat,
    });
    const depth = runScaling(brittle, { depthSizes: [4, 8, 4096], widthSizes: [10] }).series.find(
      (s) => s.axis === "depth",
    )!;
    expect(depth.failedAt).toBe(4096);
    expect(depth.points.length).toBeGreaterThan(0);
  });
});

// ---------------------------------------------------------------------------
// Reports. What matters is that a bad verdict cannot render as a good one.
// ---------------------------------------------------------------------------

describe("reports", () => {
  it("marks misses and false positives loudly", () => {
    expect(reportDetection([runDetection(alwaysSilent)])).toContain("**MISSES**");
    expect(reportFalsePositives([runFalsePositives(alwaysChanged)])).toContain("**FALSE +**");
  });

  it("never prints a miss as the number zero in a lower-is-better column", () => {
    const rendered = reportMoves([runMoves(alwaysSilent)]);
    expect(rendered).toContain("**MISSES**");
    expect(rendered).not.toMatch(/\|\s+\*\*0\*\*\s+\|/);
  });

  it("ranks a subject that always fires below one that is merely incomplete", () => {
    const rendered = reportWrongAnswers(
      [runDetection(alwaysChanged), runDetection(honest)],
      [runFalsePositives(alwaysChanged), runFalsePositives(honest)],
    );
    // The honest subject has zero of each, so it must come first in a table
    // ordered by the balanced error rate.
    expect(rendered.indexOf("honest")).toBeLessThan(rendered.indexOf("always-changed"));
  });

  it("says an EER cannot be computed for a subject with no threshold", () => {
    const rendered = reportWrongAnswers([runDetection(honest)], [runFalsePositives(honest)]);
    expect(rendered).toContain("equal error rate");
    expect(rendered).toContain("HTER");
  });

  it("says what it did not measure", () => {
    expect(reportFalsePositives([])).toBe("");
  });
});

// ---------------------------------------------------------------------------
// The summary metric. The first version added the two raw counts, which have
// different denominators, so the ranking it produced was partly an artifact of
// how many probes each suite happens to contain.
// ---------------------------------------------------------------------------

describe("error rates", () => {
  const rates = (subject: Subject) =>
    errorRates([runDetection(subject)], [runFalsePositives(subject)])[0]!;

  it("normalizes each error by its own suite size", () => {
    const silent = rates(alwaysSilent);
    expect(silent.missRate).toBe(1);
    expect(silent.phantomRate).toBe(0);
    expect(silent.hter).toBe(0.5);
  });

  it("gives a flawless subject a rate of zero", () => {
    expect(rates(honest).hter).toBe(0);
  });

  it("does not let a bigger suite outvote a smaller one", () => {
    // Two subjects with the same HTER by construction: one misses every
    // detection probe, the other reports a phantom on every identity probe.
    // The suites have different sizes, so adding raw counts would rank them
    // apart even though both are wrong exactly half the time.
    const silent = rates(alwaysSilent);
    const noisy = rates(alwaysChanged);
    expect(silent.misses).not.toBe(noisy.phantoms);
    expect(silent.hter).toBeCloseTo(noisy.hter, 10);
  });

  it("orders by the balanced rate, not by the sum of counts", () => {
    const ordered = errorRates(
      [runDetection(alwaysSilent), runDetection(honest), runDetection(alwaysChanged)],
      [runFalsePositives(alwaysSilent), runFalsePositives(honest), runFalsePositives(alwaysChanged)],
    );
    expect(ordered.map((r) => r.subject)[0]).toBe("honest");
    expect(ordered.every((r, i) => i === 0 || r.hter >= ordered[i - 1]!.hter)).toBe(true);
  });
});

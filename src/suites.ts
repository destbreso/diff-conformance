// The suites.
//
// Each one asks a different question, and the questions are not
// interchangeable. Detection asks whether a real change is reported. False
// positives asks whether an imaginary one is. Moves asks how big the answer is.
// Round trip asks whether the answer is *right*, which is the only suite that
// reads a patch's content. Scaling asks what it costs.
//
// A note on what counts as failure. Throwing is never a failure in this
// harness. A library that refuses a cyclic input is telling the truth about its
// scope; one that returns a confident wrong patch is not. Every suite therefore
// records "threw" as its own outcome rather than folding it into a pass or a
// fail, and the reports keep the column.

import { performance } from "node:perf_hooks";
import { inspect } from "node:util";

import { CHANGE_PROBES, IDENTITY_PROBES, MOVE_PROBES } from "./cases.js";
import type {
  ChangeProbe,
  DetectionResult,
  FalsePositiveResult,
  IdentityProbe,
  LocalOutcome,
  MoveProbe,
  MoveResult,
  RoundTripResult,
  ScalingPoint,
  ScalingResult,
  ScalingSeries,
  Subject,
} from "./types.js";

const MAX_SAMPLE = 200;

/**
 * Render a patch for a report.
 *
 * Not `JSON.stringify`. A patch whose only operation sets a key to `undefined`
 * serializes to `{}`, so the report printed "1 operation: {}" and the row read
 * as a counting bug rather than as the finding it was. The same applies to a
 * patch carrying a function, a Map, or a BigInt, all of which these libraries
 * do emit. `inspect` shows what is actually there.
 */
function preview(patch: unknown): string {
  try {
    const text = inspect(patch, { depth: 4, breakLength: Infinity, compact: true });
    return text.length > MAX_SAMPLE ? `${text.slice(0, MAX_SAMPLE)}...` : text;
  } catch {
    return "(patch could not be rendered)";
  }
}

/** Run one comparison, turning a throw into a recorded outcome. */
export function attempt(subject: Subject, a: unknown, b: unknown): LocalOutcome {
  let patch: unknown;
  try {
    patch = subject.run(a, b);
  } catch (err) {
    return { status: "threw", message: err instanceof Error ? err.message : String(err) };
  }
  // Counting is separated from running so that a broken counter cannot be
  // reported as a broken subject.
  try {
    return { status: "ok", ops: subject.count(patch), sample: preview(patch) };
  } catch (err) {
    throw new Error(
      `the counter for ${subject.name} threw on its own output: ${
        err instanceof Error ? err.message : String(err)
      }`,
    );
  }
}

// ------------------------------------------------------------------ detection

export function runDetection(
  subject: Subject,
  probes: ReadonlyArray<ChangeProbe> = CHANGE_PROBES,
): DetectionResult {
  const findings: DetectionResult["findings"] = probes.map((probe) => {
    const outcome = attempt(subject, probe.a(), probe.b());
    if (outcome.status === "threw") {
      return { probe: probe.id, verdict: "threw" as const, expectedToDiffer: probe.expectedToDiffer, detail: outcome.message };
    }
    return {
      probe: probe.id,
      verdict: outcome.ops > 0 ? ("detected" as const) : ("missed" as const),
      expectedToDiffer: probe.expectedToDiffer,
      ops: outcome.ops,
      ...(outcome.ops === 0 ? { detail: outcome.sample } : {}),
    };
  });

  return {
    subject: subject.name,
    findings,
    misses: findings.filter((f) => f.verdict === "missed").length,
    total: probes.length,
  };
}

// ------------------------------------------------------------ false positives

/**
 * Hand the subject two structurally identical values and require silence.
 *
 * The two values are built by calling `make` twice, never by passing one
 * reference twice. That is the point: an identity shortcut would return an
 * empty patch for the wrong reason and hide the bug. Distinct-but-equal is also
 * the realistic case, since it is what deserializing the same document twice
 * produces.
 */
export function runFalsePositives(
  subject: Subject,
  probes: ReadonlyArray<IdentityProbe> = IDENTITY_PROBES,
): FalsePositiveResult {
  const findings: FalsePositiveResult["findings"] = probes.map((probe) => {
    const left = probe.make();
    const right = probe.make();
    if (left === right) {
      throw new Error(
        `identity probe "${probe.id}" returned the same reference twice, which cannot test anything`,
      );
    }
    const outcome = attempt(subject, left, right);
    if (outcome.status === "threw") {
      return { probe: probe.id, verdict: "threw" as const, about: probe.about, detail: outcome.message };
    }
    return {
      probe: probe.id,
      verdict: outcome.ops === 0 ? ("clean" as const) : ("false-positive" as const),
      about: probe.about,
      ops: outcome.ops,
      ...(outcome.ops > 0 ? { detail: outcome.sample } : {}),
    };
  });

  return {
    subject: subject.name,
    findings,
    falsePositives: findings.filter((f) => f.verdict === "false-positive").length,
    total: probes.length,
  };
}

// ---------------------------------------------------------------------- moves

export function runMoves(
  subject: Subject,
  probes: ReadonlyArray<MoveProbe> = MOVE_PROBES,
): MoveResult {
  const findings: MoveResult["findings"] = probes.map((probe) => {
    const outcome = attempt(subject, probe.a(), probe.b());
    if (outcome.status === "threw") {
      return {
        probe: probe.id,
        about: probe.about,
        ideal: probe.ideal,
        positional: probe.positional,
        verdict: "threw" as const,
        detail: outcome.message,
      };
    }
    // Zero operations is a MISS, not a tiny patch. Every move probe is a pair
    // that genuinely differs, so silence is the worst answer available, and an
    // earlier version of this suite ranked it as the best one: six subjects
    // scored a perfect move on reordered Sets by failing to see the Sets at
    // all. A scoring rule that rewards saying nothing is the same defect as a
    // detector that always fires, pointed the other way.
    const verdict =
      outcome.ops === 0
        ? ("missed" as const)
        : outcome.ops <= probe.ideal
          ? ("minimal" as const)
          : outcome.ops <= probe.positional
            ? ("positional" as const)
            : ("worse" as const);
    return {
      probe: probe.id,
      about: probe.about,
      ideal: probe.ideal,
      positional: probe.positional,
      ops: outcome.ops,
      verdict,
      ...(verdict === "worse" || verdict === "missed" ? { detail: outcome.sample } : {}),
    };
  });

  return {
    subject: subject.name,
    findings,
    minimal: findings.filter((f) => f.verdict === "minimal").length,
    missed: findings.filter((f) => f.verdict === "missed").length,
    total: probes.length,
  };
}

// ----------------------------------------------------------------- round trip

/**
 * Apply the patch to the left value and compare the result with the right.
 *
 * Comparison is by the subject-independent `equals` below rather than by any
 * one library's notion of equality, so no subject is graded by its own ruler.
 * Probes the subject already missed are excluded: an empty patch trivially
 * fails to restore anything, and reporting that as a second, separate defect
 * would double-count one bug.
 */
export function runRoundTrip(
  subject: Subject,
  probes: ReadonlyArray<ChangeProbe> = CHANGE_PROBES,
): RoundTripResult {
  const apply = subject.apply;
  if (!apply) {
    return { subject: subject.name, skipped: true, findings: [], failures: 0, total: 0, ungradable: 0 };
  }

  const findings: Array<RoundTripResult["findings"][number]> = [];
  let ungradable = 0;
  for (const probe of probes) {
    let patch: unknown;
    try {
      patch = subject.run(probe.a(), probe.b());
      if (subject.count(patch) === 0) continue;
    } catch {
      continue;
    }

    // A fresh left value, because several appliers mutate the document they are
    // given, and one that did so on the value we then compared against would
    // pass this suite by accident.
    const expected = probe.b();
    let restored: unknown;
    try {
      restored = apply(patch, probe.a());
    } catch (err) {
      findings.push({
        probe: probe.id,
        verdict: "threw",
        detail: err instanceof Error ? err.message : String(err),
      });
      continue;
    }

    // Applying and grading are separate on purpose. If `equals` refuses the
    // pair, the harness cannot judge this probe, and recording that as a
    // subject failure would charge the candidate for the grader's blind spot.
    try {
      const ok = equals(restored, expected);
      findings.push({
        probe: probe.id,
        verdict: ok ? "restored" : "wrong",
        ...(ok ? {} : { detail: preview(restored) }),
      });
    } catch {
      ungradable++;
    }
  }

  return {
    subject: subject.name,
    skipped: false,
    findings,
    failures: findings.filter((f) => f.verdict !== "restored").length,
    total: findings.length,
    ungradable,
  };
}

/**
 * Structural equality over the JavaScript value graph, used only to grade the
 * round trip.
 *
 * Deliberately independent of every subject, and deliberately strict: `Object.is`
 * at the leaves so 0 and -0 and two NaNs are handled the way the language says,
 * constructor identity so a Uint8Array is not an Int8Array, and Map compared by
 * entry rather than by reference. It refuses cycles by depth limit rather than
 * pretending to handle them, since the round-trip suite has no cyclic probes
 * that survive to it.
 */
export function equals(x: unknown, y: unknown, depth = 0): boolean {
  if (depth > 200) throw new RangeError("equals: input too deep, or cyclic");
  if (Object.is(x, y)) return true;
  if (x === null || y === null || typeof x !== "object" || typeof y !== "object") return false;
  if (Object.getPrototypeOf(x) !== Object.getPrototypeOf(y)) return false;

  if (x instanceof Date) return Object.is(x.getTime(), (y as Date).getTime());
  if (x instanceof RegExp) return x.source === (y as RegExp).source && x.flags === (y as RegExp).flags;
  if (ArrayBuffer.isView(x)) {
    const a = new Uint8Array((x as ArrayBufferView).buffer, (x as ArrayBufferView).byteOffset, (x as ArrayBufferView).byteLength);
    const bView = y as ArrayBufferView;
    const b = new Uint8Array(bView.buffer, bView.byteOffset, bView.byteLength);
    return a.length === b.length && a.every((v, i) => v === b[i]);
  }
  if (x instanceof Map) {
    const other = y as Map<unknown, unknown>;
    if (x.size !== other.size) return false;
    const left = [...x.entries()];
    const right = [...other.entries()];
    return left.every(([k, v], i) => equals(k, right[i]![0], depth + 1) && equals(v, right[i]![1], depth + 1));
  }
  if (x instanceof Set) {
    const other = y as Set<unknown>;
    if (x.size !== other.size) return false;
    const left = [...x];
    const right = [...other];
    return left.every((v, i) => equals(v, right[i], depth + 1));
  }
  if (Array.isArray(x)) {
    const other = y as unknown[];
    return x.length === other.length && x.every((v, i) => equals(v, other[i], depth + 1));
  }

  const kx = Object.keys(x as object).sort();
  const ky = Object.keys(y as object).sort();
  if (kx.length !== ky.length || kx.some((k, i) => k !== ky[i])) return false;
  return kx.every((k) =>
    equals((x as Record<string, unknown>)[k], (y as Record<string, unknown>)[k], depth + 1),
  );
}

// -------------------------------------------------------------------- scaling

// Log-spaced and deep enough to see a superlinear term.
//
// These used to stop at 512, and 512 is not deep enough to catch anything: a
// diff whose MEMORY is quadratic in depth looks perfectly linear across this
// axis until a few thousand levels, so the suite reported a clean 1.00 exponent
// for an engine that exhausts a multi-gigabyte heap at twenty thousand. An
// instrument whose range excludes the failure cannot report the failure.
export const DEPTH_SIZES = [64, 256, 1024, 4096, 8192] as const;
export const WIDTH_SIZES = [250, 500, 1000, 2000, 4000] as const;

/** A chain of nested objects `n` levels deep, with one changed leaf. */
function buildDepth(n: number, leaf: unknown): unknown {
  let node: unknown = leaf;
  for (let i = 0; i < n; i++) node = { next: node };
  return node;
}

/** A flat array of `n` records, with one changed field in the middle. */
function buildWidth(n: number, changedAt: number): unknown {
  return {
    rows: Array.from({ length: n }, (_, i) => ({
      id: i,
      name: `row-${i}`,
      score: i === changedAt ? -1 : i,
    })),
  };
}

/**
 * Median of several timed repetitions, each on a freshly built input.
 *
 * Fresh inputs are not a nicety. In the sibling harness a subject that
 * memoized on object identity measured at a growth exponent of 0.00 with a
 * perfect fit, because the untimed warm-up had filled its cache and the timed
 * runs were reading it. Reusing one input measures the memo, not the work.
 */
function timeMedian(run: () => void, reps: number): number {
  const samples: number[] = [];
  for (let i = 0; i < reps; i++) {
    const start = performance.now();
    run();
    samples.push(performance.now() - start);
  }
  samples.sort((p, q) => p - q);
  return samples[Math.floor(samples.length / 2)]!;
}

/**
 * Least-squares slope of log(time) against log(size).
 *
 * The slope is the exponent of the power law, so 1 is linear and 2 quadratic.
 * `rSquared` comes back with it because a bad fit makes the exponent
 * meaningless, and quoting an exponent without its fit quality is how a noisy
 * five-point measurement turns into a confident false claim.
 */
export function fitExponent(points: ReadonlyArray<ScalingPoint>): { exponent: number; rSquared: number } {
  const usable = points.filter((p) => p.ms > 0 && p.n > 0);
  if (usable.length < 2) return { exponent: NaN, rSquared: NaN };

  const xs = usable.map((p) => Math.log(p.n));
  const ys = usable.map((p) => Math.log(p.ms));
  const n = xs.length;
  const mx = xs.reduce((s, v) => s + v, 0) / n;
  const my = ys.reduce((s, v) => s + v, 0) / n;

  let sxy = 0;
  let sxx = 0;
  for (let i = 0; i < n; i++) {
    sxy += (xs[i]! - mx) * (ys[i]! - my);
    sxx += (xs[i]! - mx) ** 2;
  }
  if (sxx === 0) return { exponent: NaN, rSquared: NaN };

  const slope = sxy / sxx;
  const intercept = my - slope * mx;
  let ssRes = 0;
  let ssTot = 0;
  for (let i = 0; i < n; i++) {
    ssRes += (ys[i]! - (intercept + slope * xs[i]!)) ** 2;
    ssTot += (ys[i]! - my) ** 2;
  }
  return { exponent: slope, rSquared: ssTot === 0 ? 1 : 1 - ssRes / ssTot };
}

export function runScaling(
  subject: Subject,
  options: { reps?: number; depthSizes?: ReadonlyArray<number>; widthSizes?: ReadonlyArray<number> } = {},
): ScalingResult {
  const reps = options.reps ?? 7;
  const axes: Array<{ axis: ScalingSeries["axis"]; sizes: ReadonlyArray<number>; make: (n: number) => [unknown, unknown] }> = [
    {
      axis: "depth",
      sizes: options.depthSizes ?? DEPTH_SIZES,
      make: (n) => [buildDepth(n, "before"), buildDepth(n, "after")],
    },
    {
      axis: "width",
      sizes: options.widthSizes ?? WIDTH_SIZES,
      make: (n) => [buildWidth(n, 0), buildWidth(n, Math.floor(n / 2))],
    },
  ];

  const series: ScalingSeries[] = [];
  for (const { axis, sizes, make } of axes) {
    const points: ScalingPoint[] = [];
    let failedAt: number | undefined;

    for (const n of sizes) {
      const inputs = Array.from({ length: reps }, () => make(n));
      let ops = 0;
      try {
        // Warm-up on its own input, so JIT compilation is not charged to the
        // first timed run and the timed runs never see a repeated value.
        const [wa, wb] = make(n);
        ops = subject.count(subject.run(wa, wb));
        let i = 0;
        const ms = timeMedian(() => {
          const [a, b] = inputs[i++ % inputs.length]!;
          subject.run(a, b);
        }, reps);
        points.push({ n, ms, ops });
      } catch {
        failedAt = n;
        break;
      }
    }

    const fit = fitExponent(points);
    series.push({
      axis,
      points,
      exponent: fit.exponent,
      rSquared: fit.rSquared,
      ...(failedAt !== undefined ? { failedAt } : {}),
    });
  }

  return { subject: subject.name, series };
}

// Core types. An implementation under test is reduced to a small uniform
// surface (a `Subject`): given two JavaScript values it returns a patch, and it
// tells the harness how to count the operations in that patch.
//
// The second half is not boilerplate, it is the hard part. These libraries emit
// five mutually incompatible shapes for the same idea, and the first version of
// the audit that led to this tool counted top-level entries uniformly and
// scored a four-change patch as one operation. A harness that miscounts is
// worse than no harness, because it produces a table.

/**
 * How a subject encodes a patch. This decides how a report reads it, and
 * whether the RFC 6902 checks apply at all.
 */
export type PatchFormat =
  /** `[{op,path,value}]`, RFC 6902 or close to it. */
  | "rfc6902"
  /** A flat array of operations in the library's own shape. */
  | "flat-ops"
  /** An object mirroring the input's shape whose leaves are the changed values. */
  | "mirror"
  /** jsondiffpatch's delta: arrays as leaves, sigil keys, `_t` array tags. */
  | "delta"
  /** A recursive tree of change nodes. */
  | "changes-tree";

/**
 * One implementation under test.
 *
 * `run` may throw, and a throw is a result rather than an error. Refusing a
 * cyclic input is an honest answer; returning a wrong patch for it is not, and
 * telling those two apart is most of what this harness is for.
 */
export interface Subject {
  name: string;
  format: PatchFormat;
  run: (a: unknown, b: unknown) => unknown;
  /**
   * How many leaf operations the patch contains. Zero means "no change
   * reported", which is the answer the detection and false-positive suites are
   * built around, so this must be exact rather than approximate.
   */
  count: (patch: unknown) => number;
  /**
   * Apply a patch to the left value, when the library ships an applier. Enables
   * the round-trip suite, which is the only check that reads the patch's
   * *content* rather than its size.
   */
  apply?: (patch: unknown, a: unknown) => unknown;
  /** Package and version, for reporting (e.g. "microdiff@1.5.0"). */
  source?: string;
  /** Free-text caveat surfaced in reports. */
  note?: string;
}

/**
 * What happened when a subject was run once, in this process.
 *
 * A throw is a legitimate outcome rather than an error: refusing an input you
 * do not model is honest, and telling that apart from returning a confident
 * wrong patch is most of what this harness is for.
 */
export type LocalOutcome =
  | { status: "ok"; ops: number; sample: string }
  | { status: "threw"; message: string };

/**
 * What happened when a subject was run in an isolated child process, where two
 * more answers become observable. They are separate from {@link LocalOutcome}
 * because an in-process run cannot report either one: by the time the heap is
 * exhausted there is nobody left to write the result down.
 */
export type Outcome =
  | LocalOutcome
  /** The process died, in practice always by exhausting the heap. */
  | { status: "crashed" }
  /** Never returned within the time limit. */
  | { status: "hung" };

// --------------------------------------------------------------- test inputs

/**
 * Two values that genuinely differ, and why.
 *
 * Built by thunks rather than stored, so every subject receives freshly
 * allocated values. Handing the same reference to two subjects would let one
 * that memoizes on identity score better for it, and at least one library in
 * the neighbouring serializer field does exactly that.
 */
export interface ChangeProbe {
  id: string;
  a: () => unknown;
  b: () => unknown;
  /** Why these two are genuinely different values, in one sentence. */
  expectedToDiffer: string;
  tags?: ReadonlyArray<ProbeTag>;
}

/**
 * Two values that are structurally identical but not the same reference.
 *
 * The sharpest instrument here, and the one the field does worst on. A diff
 * that reports a change between two equal values is not merely noisy: in a sync
 * loop it is an infinite loop, since every poll produces a patch that produces
 * a write that produces a patch, and in an audit trail it is a permanent record
 * of edits nobody made. Distinct-but-equal is also the normal case, because it
 * is what deserializing the same document twice gives you.
 */
export interface IdentityProbe {
  id: string;
  make: () => unknown;
  /** What kind of value this is, for the report. */
  about: string;
  tags?: ReadonlyArray<ProbeTag>;
}

/**
 * A pair whose minimal patch is known, so the size of a patch can be judged
 * rather than merely recorded.
 */
export interface MoveProbe {
  id: string;
  a: () => unknown;
  b: () => unknown;
  /** Operations a patch needs if the implementation detects the move. */
  ideal: number;
  /** Operations a purely positional diff emits, for the report's contrast column. */
  positional: number;
  about: string;
}

export type ProbeTag =
  | "json"        // representable in plain JSON
  | "beyond-json" // Map, Set, TypedArray, BigInt, Date, RegExp, class instances
  | "structural"  // cycles, sparse arrays, prototypes
  | "identity";   // distinct-but-equal instances

// ------------------------------------------------------------- suite results

/**
 * Detection: the subject was handed two values that differ and must say so.
 *
 * `misses` is the count that matters. A miss is a silent wrong answer, which in
 * a sync pipeline means the change never propagates and in an audit log means
 * the edit was never recorded.
 */
export interface DetectionResult {
  subject: string;
  findings: ReadonlyArray<{
    probe: string;
    verdict: "detected" | "missed" | "threw" | "crashed" | "hung";
    expectedToDiffer: string;
    ops?: number;
    detail?: string;
  }>;
  misses: number;
  total: number;
}

/**
 * False positives: the subject was handed two equal values and must say nothing.
 *
 * A throw is not a failure here. Refusing a type you do not model is honest;
 * inventing a change in it is not.
 */
export interface FalsePositiveResult {
  subject: string;
  findings: ReadonlyArray<{
    probe: string;
    verdict: "clean" | "false-positive" | "threw" | "crashed" | "hung";
    about: string;
    ops?: number;
    detail?: string;
  }>;
  falsePositives: number;
  total: number;
}

export interface MoveResult {
  subject: string;
  findings: ReadonlyArray<{
    probe: string;
    about: string;
    ideal: number;
    positional: number;
    ops?: number;
    verdict: "minimal" | "positional" | "worse" | "missed" | "threw" | "crashed" | "hung";
    detail?: string;
  }>;
  /** Probes where the subject emitted the minimal patch. */
  minimal: number;
  /** Probes where it emitted nothing at all, which is not a small patch. */
  missed: number;
  total: number;
}

/**
 * Round trip: apply the patch to the left value and compare with the right.
 *
 * The only suite that reads what a patch says rather than how big it is. A
 * subject with no applier is skipped rather than failed, since shipping a diff
 * without a patcher is a legitimate scope decision.
 */
export interface RoundTripResult {
  subject: string;
  skipped: boolean;
  findings: ReadonlyArray<{
    probe: string;
    verdict: "restored" | "wrong" | "threw" | "crashed" | "hung";
    detail?: string;
  }>;
  failures: number;
  total: number;
  /**
   * Probes the harness could not grade, because its own equality check refused
   * the pair (a cycle, in practice). Counted separately and never charged to
   * the subject: a grader that blames the candidate for its own blind spot is
   * the same defect as a benchmark that repairs a subject's answer.
   */
  ungradable: number;
}

/** One measured point on a scaling curve. */
export interface ScalingPoint {
  /** Input size: nesting levels on the depth axis, elements on the width axis. */
  n: number;
  /** Median of several timed repetitions, in milliseconds. */
  ms: number;
  ops: number;
}

/**
 * How cost grows along one axis. `exponent` is the slope of log(time) against
 * log(size), so 1 is linear and 2 is quadratic. `rSquared` travels with it
 * because a poor fit means the cost is not a clean power law and the exponent
 * should not be quoted alone.
 */
export interface ScalingSeries {
  axis: "depth" | "width";
  points: ReadonlyArray<ScalingPoint>;
  exponent: number;
  rSquared: number;
  /** Set when the subject failed partway up, e.g. a stack overflow. */
  failedAt?: number;
}

export interface ScalingResult {
  subject: string;
  series: ReadonlyArray<ScalingSeries>;
  /**
   * Set when the isolated run did not finish. Reported rather than left blank:
   * "this subject is too slow to measure inside the time limit" is a
   * measurement, and printing an empty cell instead would hide it.
   */
  fate?: "crashed" | "hung";
}

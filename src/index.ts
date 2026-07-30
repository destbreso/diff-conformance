// diff-conformance: a correctness harness for JavaScript structural diff
// libraries.
//
// The premise. A diff makes two promises, and only one of them gets tested.
// Everybody checks that a change is reported. Almost nobody checks the other
// direction: that a change which did not happen is *not* reported. The second
// is where this field quietly fails, and its failure mode is worse, because a
// phantom patch in a sync loop is an infinite loop and in an audit trail is a
// permanent record of edits nobody made.
//
// The suites:
//
//   detection        a change that happened must be reported
//   false-positives  a change that did not happen must not be
//   moves            how big the patch is, against the minimal one
//   round-trip       apply the patch and get the right value back
//   scaling          how cost grows with depth and width
//
// Two structural decisions worth knowing about. Operations are counted by a
// per-format extractor rather than uniformly, because these libraries emit five
// incompatible shapes and a uniform count scored a four-change patch as one.
// And each subject runs in a capped child process, because at least one of them
// exhausts the heap on a cyclic input and takes the whole run with it.
//
// It has no opinion about which library you should use, and it is not the
// companion of any one of them. Bring your own with `defineSubject`.

export { builtinSubjects, countDelta, countFlat, countMirror, countTree, defineSubject } from "./adapters.js";
export { CHANGE_PROBES, CHANGE_PROBES_BY_ID, IDENTITY_PROBES, IDENTITY_PROBES_BY_ID, MOVE_PROBES, MOVE_PROBES_BY_ID } from "./cases.js";
export { runIsolated } from "./isolate.js";
export type { IsolateOptions, SuiteResult } from "./isolate.js";
export {
  attempt,
  equals,
  fitExponent,
  runDetection,
  runFalsePositives,
  runMoves,
  runRoundTrip,
  runScaling,
  DEPTH_SIZES,
  WIDTH_SIZES,
} from "./suites.js";
export {
  reportDetection,
  reportFalsePositives,
  reportHeader,
  reportMoves,
  reportRoundTrip,
  reportScaling,
  reportWrongAnswers,
  errorRates,
} from "./report.js";
export type { ErrorRates } from "./report.js";
export { ISOLATED_SUITES, probeIdsFor } from "./worker.js";
export type { IsolatedSuite } from "./worker.js";
export type {
  ChangeProbe,
  DetectionResult,
  FalsePositiveResult,
  IdentityProbe,
  LocalOutcome,
  MoveProbe,
  MoveResult,
  Outcome,
  PatchFormat,
  ProbeTag,
  RoundTripResult,
  ScalingPoint,
  ScalingResult,
  ScalingSeries,
  Subject,
} from "./types.js";

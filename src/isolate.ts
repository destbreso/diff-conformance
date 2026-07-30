// Running a suite in a child process, and degrading gracefully when it dies.
//
// The strategy is two-tier, because the two obvious ones are both bad. One fork
// per subject is fast and loses every result for a subject whose process dies.
// One fork per probe never loses anything and pays a process launch for every
// cell in the matrix. So: fork per suite, and only when that child dies, retry
// that suite one probe at a time to find out which probe killed it.
//
// The common case costs one fork. The interesting case costs one fork per
// probe, and only for the subject that earned it.

import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import type {
  DetectionResult,
  FalsePositiveResult,
  MoveResult,
  RoundTripResult,
  ScalingResult,
} from "./types.js";
import { probeIdsFor, type IsolatedSuite } from "./worker.js";

const execFileAsync = promisify(execFile);

export interface IsolateOptions {
  /** Heap ceiling for the child, in megabytes. */
  memoryMb?: number;
  /** Wall-clock limit for one child, in milliseconds. */
  timeoutMs?: number;
  /** Path to the worker entry point. Defaults to the one shipped beside this file. */
  workerPath?: string;
}

export type SuiteResult =
  | DetectionResult
  | FalsePositiveResult
  | MoveResult
  | RoundTripResult
  | ScalingResult;

type ChildFate = { ok: true; value: SuiteResult } | { ok: false; fate: "crashed" | "hung" };

function workerEntry(explicit?: string): string {
  if (explicit) return explicit;
  // The child entry sitting next to this module, so the same code path works
  // from dist and from a vitest run against src.
  const ext = import.meta.url.endsWith(".ts") ? ".ts" : ".js";
  return fileURLToPath(new URL(`./worker-main${ext}`, import.meta.url));
}

async function runChild(
  subject: string,
  suite: IsolatedSuite,
  probeId: string | undefined,
  options: IsolateOptions,
): Promise<ChildFate> {
  const memoryMb = options.memoryMb ?? 256;
  // Scaling is a timing suite by nature and legitimately takes minutes for a
  // slow subject, so it gets a much longer default than the correctness suites.
  // One subject in the field needs about ninety seconds here, and cutting it
  // off at twenty would report "no data" for what is really "very slow".
  const timeoutMs = options.timeoutMs ?? (suite === "scaling" ? 180_000 : 20_000);
  const args = [`--max-old-space-size=${memoryMb}`, workerEntry(options.workerPath), subject, suite];
  if (probeId !== undefined) args.push(probeId);

  try {
    const { stdout } = await execFileAsync(process.execPath, args, {
      timeout: timeoutMs,
      maxBuffer: 32 * 1024 * 1024,
      encoding: "utf8",
    });
    const parsed = JSON.parse(stdout) as SuiteResult & { error?: string };
    if (parsed.error) throw new Error(parsed.error);
    return { ok: true, value: parsed };
  } catch (err) {
    // A child that dies is a result, not an error, and the two ways it can die
    // mean different things about the library: "took too long" and "exhausted
    // the heap" are both worth reporting, and neither is a throw.
    const killed = (err as { killed?: boolean }).killed === true;
    const signal = (err as { signal?: string }).signal;
    if (killed || signal === "SIGTERM") return { ok: false, fate: "hung" };
    return { ok: false, fate: "crashed" };
  }
}

/** A findings-bearing suite result, which is all of them except scaling. */
type WithFindings = Extract<SuiteResult, { findings: ReadonlyArray<unknown> }>;

const isFindings = (r: SuiteResult): r is WithFindings => Array.isArray((r as WithFindings).findings);

/**
 * Rebuild a suite result's summary counters after merging findings from several
 * children. The counters are recomputed rather than summed, so a merge cannot
 * quietly disagree with the rows it is summarizing.
 */
function recount(subject: string, suite: IsolatedSuite, findings: any[]): SuiteResult {
  const base = { subject, findings };
  switch (suite) {
    case "detection":
      return { ...base, misses: findings.filter((f) => f.verdict === "missed").length, total: findings.length } as DetectionResult;
    case "false-positives":
      return { ...base, falsePositives: findings.filter((f) => f.verdict === "false-positive").length, total: findings.length } as FalsePositiveResult;
    case "moves":
      return { ...base, minimal: findings.filter((f) => f.verdict === "minimal").length, missed: findings.filter((f) => f.verdict === "missed").length, total: findings.length } as MoveResult;
    case "round-trip":
      return { ...base, skipped: false, failures: findings.filter((f) => f.verdict !== "restored").length, total: findings.length, ungradable: 0 } as RoundTripResult;
    case "scaling":
      throw new Error("scaling has no findings to merge");
  }
}

/** The row a dead child leaves behind, shaped for whichever suite it was running. */
function fatality(suite: IsolatedSuite, probe: string, fate: "crashed" | "hung"): any {
  const detail =
    fate === "crashed"
      ? "the child process died, in practice by exhausting the heap"
      : "the child process never returned within the time limit";
  switch (suite) {
    case "detection":
      return { probe, verdict: fate, expectedToDiffer: "", detail };
    case "false-positives":
      return { probe, verdict: fate, about: "", detail };
    case "moves":
      return { probe, verdict: fate, about: "", ideal: 0, positional: 0, detail };
    case "round-trip":
      return { probe, verdict: fate, detail };
    case "scaling":
      throw new Error("scaling has no findings to merge");
  }
}

/**
 * Run one suite for one built-in subject in a child process.
 *
 * Only built-in subjects can be isolated: a subject you built with
 * `defineSubject` is a closure, and a closure cannot cross a process boundary.
 * Those run in-process, which is fine for anything that does not take the
 * process down with it, and the CLI says which ones it could not isolate.
 */
export async function runIsolated(
  subject: string,
  suite: IsolatedSuite,
  options: IsolateOptions = {},
): Promise<SuiteResult> {
  const whole = await runChild(subject, suite, undefined, options);
  if (whole.ok) return whole.value;

  if (suite === "scaling") {
    // Nothing to retry probe by probe: the suite is one continuous measurement.
    // The fate is the result.
    return { subject, series: [], fate: whole.fate } satisfies ScalingResult;
  }

  // The child died somewhere in the suite. Retry probe by probe so the report
  // can name the probe that did it instead of blanking the whole row.
  const findings: any[] = [];
  for (const probe of probeIdsFor(suite)) {
    const one = await runChild(subject, suite, probe, options);
    if (one.ok && isFindings(one.value)) findings.push(...one.value.findings);
    else if (!one.ok) findings.push(fatality(suite, probe, one.fate));
  }
  return recount(subject, suite, findings);
}

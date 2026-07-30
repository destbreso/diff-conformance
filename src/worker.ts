// The child process that runs one suite, for one subject, and prints JSON.
//
// This exists because of a single measured fact: at least one popular subject
// exhausts the heap on a cyclic input rather than throwing, and a harness that
// shares its process dies with it, losing every unrelated result in the run. An
// in-process try/catch cannot help, because by the time the allocator gives up
// there is nobody left to write the answer down.
//
// So "exhausted the heap" and "never returned" become recorded outcomes like
// any other, which is the only way a report can say them out loud.

import { builtinSubjects } from "./adapters.js";
import { CHANGE_PROBES, IDENTITY_PROBES, MOVE_PROBES } from "./cases.js";
import { runDetection, runFalsePositives, runMoves, runRoundTrip, runScaling } from "./suites.js";

export const ISOLATED_SUITES = ["detection", "false-positives", "moves", "round-trip", "scaling"] as const;
export type IsolatedSuite = (typeof ISOLATED_SUITES)[number];

/** Probe ids a suite would run, in order. The parent needs these to retry one at a time. */
export function probeIdsFor(suite: IsolatedSuite): string[] {
  switch (suite) {
    case "detection":
    case "round-trip":
      return CHANGE_PROBES.map((p) => p.id);
    case "false-positives":
      return IDENTITY_PROBES.map((p) => p.id);
    case "moves":
      return MOVE_PROBES.map((p) => p.id);
    case "scaling":
      return [];
  }
}

/**
 * Run one suite for one built-in subject and return the JSON to print.
 *
 * Pure, and side-effect free on import. The entry point that actually runs it
 * lives in its own file, because the bundler inlines a shared module into every
 * entry that imports it: with the run guarded by `import.meta.url` inside this
 * file, the copy compiled into the CLI saw the CLI's own path, decided it had
 * been executed directly, and printed a JSON error over the report.
 */
export async function runWorker(argv: ReadonlyArray<string>): Promise<string> {
  const [subjectName, suite, probeId] = argv as [string, IsolatedSuite, string?];
  const { subjects } = await builtinSubjects();
  const subject = subjects.find((s) => s.name === subjectName);
  if (!subject) {
    throw new Error(`no built-in subject named ${subjectName}`);
  }

  const only = <T extends { id: string }>(all: ReadonlyArray<T>): ReadonlyArray<T> =>
    probeId ? all.filter((p) => p.id === probeId) : all;

  switch (suite) {
    case "detection":
      return JSON.stringify(runDetection(subject, only(CHANGE_PROBES)));
    case "false-positives":
      return JSON.stringify(runFalsePositives(subject, only(IDENTITY_PROBES)));
    case "moves":
      return JSON.stringify(runMoves(subject, only(MOVE_PROBES)));
    case "round-trip":
      return JSON.stringify(runRoundTrip(subject, only(CHANGE_PROBES)));
    case "scaling":
      return JSON.stringify(runScaling(subject));
    default:
      throw new Error(`unknown suite ${String(suite)}`);
  }
}

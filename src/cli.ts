#!/usr/bin/env node
// diff-conformance CLI.
//
// Argument handling is citty's job. In the sibling harness the first draft
// parsed argv by hand with a `!arg.startsWith("-")` filter, which swept up the
// *values* of string flags as if they were positional suite names, so
// `--only microdiff` failed with "unknown suite microdiff". Use `args._`.
//
// The report is plain markdown. Colour is applied only when stdout is a TTY, so
// piping to a file or a pull request produces clean text with no escape codes.

import { defineCommand, runMain } from "citty";
import pc from "picocolors";

import { builtinSubjects } from "./adapters.js";
import { runIsolated } from "./isolate.js";
import {
  reportDetection,
  reportFalsePositives,
  reportHeader,
  reportMoves,
  reportRoundTrip,
  reportScaling,
  reportWrongAnswers,
} from "./report.js";
import { runDetection, runFalsePositives, runMoves, runRoundTrip, runScaling } from "./suites.js";
import type {
  DetectionResult,
  FalsePositiveResult,
  MoveResult,
  RoundTripResult,
  ScalingResult,
  Subject,
} from "./types.js";
import type { IsolatedSuite } from "./worker.js";

const SUITES = ["detection", "false-positives", "moves", "round-trip", "scaling"] as const;
type SuiteName = (typeof SUITES)[number];
const DEFAULT_SUITES: SuiteName[] = ["detection", "false-positives", "moves"];

const isTTY = process.stdout.isTTY === true;
const note = (s: string) => (isTTY ? pc.dim(s) : s);

function colourize(markdown: string): string {
  if (!isTTY) return markdown;
  return markdown
    .replace(/\*\*MISSES\*\*/g, pc.red("MISSES"))
    .replace(/\*\*FALSE \+\*\*/g, pc.red("FALSE +"))
    .replace(/\*\*DIED\*\*/g, pc.red("DIED"))
    .replace(/\*\*HANGS\*\*/g, pc.red("HANGS"))
    .replace(/\bthrows\b/g, pc.yellow("throws"))
    .replace(/^(#{1,3} .*)$/gm, (m) => pc.bold(m));
}

/** Progress on stderr, so it never contaminates a piped report. */
function progress(message: string): void {
  if (isTTY) process.stderr.write(note(`  ${message}\n`));
}

/**
 * Run one suite for one subject, in a child process when the subject is a
 * built-in one and in this process otherwise.
 *
 * A subject registered through `defineSubject` is a closure, and a closure
 * cannot cross a process boundary, so it cannot be isolated. That is a real
 * limitation rather than an oversight, and the CLI says so at the end of the
 * run instead of leaving the reader to assume every row was equally protected.
 */
async function runSuite(
  subject: Subject,
  suite: SuiteName,
  isolated: boolean,
): Promise<unknown> {
  if (isolated) return runIsolated(subject.name, suite as IsolatedSuite);
  switch (suite) {
    case "detection":
      return runDetection(subject);
    case "false-positives":
      return runFalsePositives(subject);
    case "moves":
      return runMoves(subject);
    case "round-trip":
      return runRoundTrip(subject);
    case "scaling":
      return runScaling(subject);
  }
}

const main = defineCommand({
  meta: {
    name: "diff-conformance",
    version: __PKG_VERSION__,
    description:
      "Correctness harness for JavaScript structural diff libraries. Measures whatever supported " +
      "packages are installed: nothing is bundled, nothing is pinned.",
  },
  args: {
    suites: {
      type: "positional",
      required: false,
      description: `which suites to run (${SUITES.join(", ")}, or "all"). Default: ${DEFAULT_SUITES.join(", ")}`,
    },
    only: {
      type: "string",
      description: "comma-separated subject names to restrict to",
    },
    list: {
      type: "boolean",
      description: "list the subjects found and exit",
    },
    "no-isolate": {
      type: "boolean",
      description:
        "run subjects in this process. Faster, but a subject that exhausts the heap takes the whole run with it",
    },
  },
  async run({ args }) {
    const { subjects: all, missing } = await builtinSubjects();

    if (args.list) {
      process.stdout.write(`${reportHeader(all, missing)}\n`);
      return;
    }

    const only = typeof args.only === "string" ? args.only.split(",").map((s) => s.trim()) : undefined;
    const subjects = only ? all.filter((s) => only.includes(s.name)) : all;
    if (subjects.length === 0) {
      process.stderr.write("no subjects to measure. Install one of the supported packages, or check --only.\n");
      process.exitCode = 1;
      return;
    }

    // citty binds only the FIRST positional to `args.suites`, so a multi-suite
    // invocation needs the full list from `args._`.
    const positional = ((args._ ?? []) as string[]).filter(Boolean);
    const requested = positional.length > 0 ? positional : DEFAULT_SUITES;
    const chosen: SuiteName[] = requested.includes("all")
      ? [...SUITES]
      : (requested as SuiteName[]);
    const unknown = chosen.filter((s) => !SUITES.includes(s));
    if (unknown.length > 0) {
      process.stderr.write(`unknown suite: ${unknown.join(", ")}. Known: ${SUITES.join(", ")}\n`);
      process.exitCode = 1;
      return;
    }

    const isolated = args["no-isolate"] !== true;
    const detection: DetectionResult[] = [];
    const falsePositives: FalsePositiveResult[] = [];
    const moves: MoveResult[] = [];
    const roundTrip: RoundTripResult[] = [];
    const scaling: ScalingResult[] = [];

    for (const suite of chosen) {
      for (const subject of subjects) {
        progress(`${suite}: ${subject.name}`);
        const result = await runSuite(subject, suite, isolated);
        if (suite === "detection") detection.push(result as DetectionResult);
        else if (suite === "false-positives") falsePositives.push(result as FalsePositiveResult);
        else if (suite === "moves") moves.push(result as MoveResult);
        else if (suite === "round-trip") roundTrip.push(result as RoundTripResult);
        else scaling.push(result as ScalingResult);
      }
    }

    const sections = [reportHeader(subjects, missing)];
    if (detection.length > 0) sections.push(reportDetection(detection));
    if (falsePositives.length > 0) sections.push(reportFalsePositives(falsePositives));
    if (detection.length > 0 && falsePositives.length > 0) {
      sections.push(reportWrongAnswers(detection, falsePositives));
    }
    if (moves.length > 0) sections.push(reportMoves(moves));
    if (roundTrip.length > 0) sections.push(reportRoundTrip(roundTrip));
    if (scaling.length > 0) sections.push(reportScaling(scaling));

    process.stdout.write(`${colourize(sections.filter(Boolean).join("\n\n"))}\n`);
    if (!isolated) {
      process.stderr.write(
        note("\n  ran without process isolation: a subject that exhausts the heap would have ended the run\n"),
      );
    }
  },
});

void runMain(main);

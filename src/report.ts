// Rendering results as markdown tables.
//
// One rule runs through all of it: a cell must never be more confident than the
// measurement behind it. "threw" is printed as its own value rather than folded
// into a pass or a fail, a subject that was not measured is absent rather than
// blank, and every table is followed by the rows that failed, with the actual
// output, so a reader can disagree with the verdict rather than only with the
// summary.

import type {
  DetectionResult,
  FalsePositiveResult,
  MoveResult,
  RoundTripResult,
  ScalingResult,
  Subject,
} from "./types.js";

function table(header: ReadonlyArray<string>, rows: ReadonlyArray<ReadonlyArray<string>>): string {
  const widths = header.map((h, i) => Math.max(h.length, ...rows.map((r) => (r[i] ?? "").length)));
  const line = (cells: ReadonlyArray<string>) =>
    `| ${cells.map((c, i) => (c ?? "").padEnd(widths[i]!)).join(" | ")} |`;
  return [line(header), `| ${widths.map((w) => "-".repeat(w)).join(" | ")} |`, ...rows.map(line)].join("\n");
}

const MARK = {
  detected: "yes",
  missed: "**MISSES**",
  clean: "ok",
  "false-positive": "**FALSE +**",
  minimal: "**1**",
  threw: "throws",
  crashed: "**DIED**",
  hung: "**HANGS**",
} as const;

export function reportHeader(subjects: ReadonlyArray<Subject>, missing: ReadonlyArray<string>): string {
  const rows = subjects.map((s) => [s.name, s.source ?? "", s.format, s.apply ? "yes" : "no"]);
  const lines = [
    "## Subjects",
    "",
    table(["subject", "version", "patch format", "ships an applier"], rows),
  ];
  if (missing.length > 0) {
    lines.push(
      "",
      `Not installed, so not measured: ${missing.join(", ")}. A report that hides its own gaps is worse than no report.`,
    );
  }
  return lines.join("\n");
}

// ------------------------------------------------------------------ detection

export function reportDetection(results: ReadonlyArray<DetectionResult>): string {
  if (results.length === 0) return "";
  const probes = results[0]!.findings.map((f) => f.probe);
  const rows = probes.map((probe) => [
    probe,
    ...results.map((r) => {
      const f = r.findings.find((x) => x.probe === probe);
      return f ? MARK[f.verdict] : "";
    }),
  ]);

  const out = [
    "## Detection: a change that happened must be reported",
    "",
    "Every probe is a pair of values that genuinely differ. **MISSES** means the",
    "library reported no difference at all, which is a silent wrong answer: the",
    "change never propagates and nothing in the pipeline knows.",
    "",
    "`throws` is not a failure. Refusing a type you do not model is honest.",
    "",
    table(["probe", ...results.map((r) => r.subject)], rows),
    "",
    table(
      ["subject", "misses"],
      results.map((r) => [r.subject, `${r.misses} of ${r.total}`]),
    ),
  ];

  const why = results[0]!.findings.filter((f) => f.expectedToDiffer);
  if (why.length > 0) {
    out.push(
      "",
      "<details><summary>Why each pair is genuinely different</summary>",
      "",
      ...why.map((f) => `- \`${f.probe}\`: ${f.expectedToDiffer}`),
      "",
      "</details>",
    );
  }
  return out.join("\n");
}

// ------------------------------------------------------------ false positives

export function reportFalsePositives(results: ReadonlyArray<FalsePositiveResult>): string {
  if (results.length === 0) return "";
  const probes = results[0]!.findings.map((f) => f.probe);
  const rows = probes.map((probe) => [
    probe,
    ...results.map((r) => {
      const f = r.findings.find((x) => x.probe === probe);
      return f ? MARK[f.verdict] : "";
    }),
  ]);

  const out = [
    "## False positives: a change that did not happen must not be reported",
    "",
    "Each probe builds one value twice. The two are structurally identical and are",
    "never the same reference, which is the realistic case: it is what you get from",
    "deserializing the same document twice.",
    "",
    "A false positive is worse than a miss in the two uses that dominate this field.",
    "In state sync it is an infinite loop, because every poll produces a patch that",
    "produces a write that produces a patch. In an audit trail it is a permanent",
    "record of edits nobody made.",
    "",
    table(["identical values", ...results.map((r) => r.subject)], rows),
    "",
    table(
      ["subject", "false positives"],
      results.map((r) => [r.subject, `${r.falsePositives} of ${r.total}`]),
    ),
  ];

  const offenders = results.flatMap((r) =>
    r.findings
      .filter((f) => f.verdict === "false-positive")
      .map((f) => `- **${r.subject}** on \`${f.probe}\` (${f.ops} operations): \`${f.detail}\``),
  );
  if (offenders.length > 0) {
    out.push("", "What they actually emit for two equal values:", "", ...offenders);
  }
  return out.join("\n");
}

// ---------------------------------------------------------------------- moves

export function reportMoves(results: ReadonlyArray<MoveResult>): string {
  if (results.length === 0) return "";
  const probes = results[0]!.findings.map((f) => f.probe);
  const rows = probes.map((probe) => {
    const first = results[0]!.findings.find((x) => x.probe === probe)!;
    return [
      probe,
      String(first.ideal),
      String(first.positional),
      ...results.map((r) => {
        const f = r.findings.find((x) => x.probe === probe);
        if (!f) return "";
        // Verdict first, ops second. Zero operations renders as a miss rather
        // than as the number zero, because printing "0" in a column headed
        // "lower is better" reads as the best score in the table.
        if (f.verdict === "missed") return MARK.missed;
        if (f.ops === undefined) return MARK[f.verdict as keyof typeof MARK] ?? "";
        return f.verdict === "minimal" ? `**${f.ops}**` : String(f.ops);
      }),
    ];
  });

  return [
    "## Move detection: how big is the patch",
    "",
    "Operations emitted, lower is better. `ideal` is the minimal patch if the move",
    "is detected; `positional` is what a diff comparing index to index emits.",
    "Matching the positional column is not a failure, it is a scope decision, and",
    "the report keeps the two columns apart so you can tell which is which.",
    "",
    "**MISSES** is not a small patch. It means the subject reported nothing for a",
    "pair that genuinely differs, which is the worst answer available rather than",
    "the best one.",
    "",
    table(
      ["probe", "ideal", "positional", ...results.map((r) => r.subject)],
      rows,
    ),
    "",
    table(
      ["subject", "minimal patches", "missed entirely"],
      results.map((r) => [r.subject, `${r.minimal} of ${r.total}`, `${r.missed} of ${r.total}`]),
    ),
  ].join("\n");
}

// ----------------------------------------------------------------- round trip

export function reportRoundTrip(results: ReadonlyArray<RoundTripResult>): string {
  const measured = results.filter((r) => !r.skipped);
  const skipped = results.filter((r) => r.skipped).map((r) => r.subject);
  if (measured.length === 0 && skipped.length === 0) return "";

  const out = [
    "## Round trip: apply the patch and get the right value back",
    "",
    "The only suite that reads what a patch *says* rather than how big it is.",
    "Probes the subject already missed are excluded, since an empty patch",
    "trivially restores nothing and counting that twice would double one bug.",
    "",
    table(
      ["subject", "restored", "wrong", "threw"],
      measured.map((r) => [
        r.subject,
        String(r.findings.filter((f) => f.verdict === "restored").length),
        String(r.findings.filter((f) => f.verdict === "wrong").length),
        String(r.findings.filter((f) => f.verdict === "threw").length),
      ]),
    ),
  ];

  const ungradable = measured.reduce((n, r) => n + r.ungradable, 0);
  if (ungradable > 0) {
    out.push(
      "",
      `${ungradable} probe outcome(s) could not be graded, because the harness's own equality ` +
        "check refuses cyclic values. Not charged to any subject.",
    );
  }

  const wrong = measured.flatMap((r) =>
    r.findings
      .filter((f) => f.verdict !== "restored")
      .map((f) => `- **${r.subject}** on \`${f.probe}\` (${f.verdict}): ${f.detail ?? ""}`),
  );
  if (wrong.length > 0) out.push("", "Where the round trip did not close:", "", ...wrong);
  if (skipped.length > 0) {
    out.push("", `No applier, so not measured: ${skipped.join(", ")}.`);
  }
  return out.join("\n");
}

// -------------------------------------------------------------------- summary

/** One subject's two error rates and their balanced summary. */
export interface ErrorRates {
  subject: string;
  /** Real changes reported as nothing, over the detection probes. */
  misses: number;
  missRate: number;
  /** Empty diffs reported as changes, over the identity probes. */
  phantoms: number;
  phantomRate: number;
  /** Half total error rate: the mean of the two rates. */
  hter: number;
}

/**
 * The two error rates, as rates.
 *
 * Summing the raw counts is wrong and the first version of this report did it.
 * The two suites have different numbers of probes, so a raw total weights each
 * kind of error by how many probes happen to exist rather than by anything
 * meaningful, and the ranking it produced was partly an artifact of that. Rates
 * first, then their mean.
 */
export function errorRates(
  detection: ReadonlyArray<DetectionResult>,
  falsePositives: ReadonlyArray<FalsePositiveResult>,
): ErrorRates[] {
  return detection
    .map((d) => {
      const fp = falsePositives.find((f) => f.subject === d.subject);
      const phantoms = fp?.falsePositives ?? 0;
      const missRate = d.total > 0 ? d.misses / d.total : 0;
      const phantomRate = fp && fp.total > 0 ? phantoms / fp.total : 0;
      return {
        subject: d.subject,
        misses: d.misses,
        missRate,
        phantoms,
        phantomRate,
        hter: (missRate + phantomRate) / 2,
      };
    })
    .sort((a, b) => a.hter - b.hter);
}

/**
 * The two detection tables read together.
 *
 * Neither one is meaningful alone, and reading only the first is the specific
 * mistake this harness was built after making. A subject that answers "changed"
 * for every value of some type tops the detection table for that type and is
 * useless, because it cannot be wrong about a real change and cannot be right
 * about an unchanged one. Only the pair of numbers distinguishes a library that
 * sees a type from one that merely always reports it.
 *
 * The summary column is the **half total error rate**, borrowed from biometrics,
 * where these two errors are the false non-match rate and the false match rate.
 * Biometrics usually quotes an equal error rate instead, the point where the two
 * cross as a decision threshold sweeps, and that metric does not apply here:
 * these libraries expose no threshold, so each one is a single operating point
 * rather than a curve. HTER is what biometrics uses for exactly that situation.
 */
export function reportWrongAnswers(
  detection: ReadonlyArray<DetectionResult>,
  falsePositives: ReadonlyArray<FalsePositiveResult>,
): string {
  if (detection.length === 0) return "";
  const rows = errorRates(detection, falsePositives);
  const pct = (r: number) => `${(r * 100).toFixed(1)}%`;

  return [
    "## Both directions at once",
    "",
    "A miss and a false positive are both wrong answers, and a library is only as",
    "good as the worse of the two. Reading the detection table alone is the mistake",
    "this harness exists to prevent: a subject that answers *changed* for every",
    "value of some type will top that table for that type while being unable to be",
    "right about an unchanged one.",
    "",
    table(
      ["subject", "missed a real change", "reported a phantom one", "HTER"],
      rows.map((r) => [
        r.subject,
        `${r.misses} (${pct(r.missRate)})`,
        `${r.phantoms} (${pct(r.phantomRate)})`,
        pct(r.hter),
      ]),
    ),
    "",
    "Ranked by HTER, lowest first. **Rates, not counts**: the two suites have",
    "different numbers of probes, so adding the raw counts would weight each kind",
    "of error by how many probes happen to exist rather than by anything about the",
    "libraries.",
    "",
    "The name is borrowed from biometrics, where these are the false non-match and",
    "false match rates and their mean is the half total error rate. The metric that",
    "field usually quotes, the equal error rate, does not apply: an EER is the point",
    "where the two rates cross as a decision threshold sweeps, and none of these",
    "libraries has a threshold to sweep. Each is a single operating point. HTER is",
    "what biometrics uses when the operating point is fixed.",
    "",
    "One thing HTER assumes that this domain does not: that the two errors cost the",
    "same. A miss stops a change from propagating, while a phantom patch in a sync",
    "loop is an infinite loop and in an audit trail is a record of an edit that",
    "never happened. Weighting them properly needs a cost ratio, which is a",
    "judgement about your pipeline rather than a measurement, so both rates stay",
    "visible and you can apply your own.",
  ].join("\n");
}

// -------------------------------------------------------------------- scaling

export function reportScaling(results: ReadonlyArray<ScalingResult>): string {
  if (results.length === 0) return "";
  const fmt = (n: number) => (Number.isFinite(n) ? n.toFixed(2) : "n/a");

  const rows = results.map((r) => {
    const cell = (axis: "depth" | "width") => {
      if (r.fate === "hung") return "**did not finish**";
      if (r.fate === "crashed") return "**DIED**";
      const s = r.series.find((x) => x.axis === axis);
      if (!s) return "not run";
      if (s.points.length === 0) {
        return s.failedAt !== undefined ? `**failed at ${s.failedAt}**` : "no data";
      }
      const suffix = s.failedAt !== undefined ? ` (failed at ${s.failedAt})` : "";
      return `${fmt(s.exponent)} (r2 ${fmt(s.rSquared)})${suffix}`;
    };
    return [r.subject, cell("depth"), cell("width")];
  });

  return [
    "## Scaling: how cost grows",
    "",
    "The slope of log(time) against log(size), so 1.0 is linear and 2.0 quadratic.",
    "The r-squared travels with it on purpose: a poor fit means the cost is not a",
    "clean power law and the exponent should not be quoted on its own. These are",
    "five noisy points on one machine, so read an order of magnitude, not a ranking.",
    "",
    "**did not finish** means the subject was still running when the time limit",
    "expired, which is a measurement rather than a gap: it is far slower than the",
    "rest of the field on the same inputs.",
    "",
    table(["subject", "depth exponent", "width exponent"], rows),
  ].join("\n");
}

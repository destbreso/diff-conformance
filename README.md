# diff-conformance

A correctness harness for JavaScript structural diff libraries. It measures what
a diff actually reports, in both directions, against whatever supported packages
you have installed. Nothing is bundled and nothing is pinned.

Of the seven packages it has adapters for, three report a change between two
values that are structurally identical.

```bash
npx diff-conformance all
```

## What this is

If you have not had to pick a diff library before, here is the situation this
exists for.

A **structural diff** takes two values and reports what changed between them.
Not two files line by line: two live JavaScript values, node by node, so that
"the `score` field of the third row went from 7 to 9" comes back as one small
instruction rather than as a rewritten document. That list of instructions is a
**patch**, and a patch is what a collaborative editor sends over a socket, what
an undo stack holds, what a change log records, and what a sync loop inspects on
every poll to decide whether it has anything to send at all.

There are more of these on npm than anyone needs, seven of them popular enough
to have an adapter here, and they are not variations on a theme. They disagree
about what a value *is*: a `Date`, a `Map` used as an index, a `Set` of tags, a
`BigInt` id, a `RegExp` in a rules config, an instance of your own class, a typed
array, an object that contains itself, the same object reachable by two paths.
Each of those is either handled, silently flattened, or fatal, and which one you
get depends on the package. They disagree about how to say what changed, too:
this harness has to read five mutually incompatible patch shapes, an RFC 6902
operation list, a flat list in the library's own shape, an object mirroring the
input whose leaves are the changes, a delta with sigil keys and array tags, and a
recursive tree of change nodes. So the choice is a real engineering decision, and
it cannot be made by reading the seven READMEs, because each of them documents
the cases it gets right.

**A harness is the instrument, not the finding.** This package does not diff
anything. It holds the probes, the rule for counting operations inside each of
those five formats, the process isolation and the report. You point it at
whichever libraries you have installed and it prints the table. It has no
favorite: the default panel is the seven popular npm packages, my own diff
implementation is not one of them, and it enters through the same
`defineSubject` door as anybody else's, because a comparison whose default
configuration includes the comparison author's product is an advertisement.

## The premise

A diff makes two promises, and only one of them ever gets tested.

Everybody checks that a change is reported. Almost nobody checks the other
direction: that a change which **did not happen** is not reported. That second
direction is where this field quietly fails, and its failure mode is the worse
of the two. A phantom patch in a state-sync loop is an infinite loop, because
every poll produces a patch that produces a write that produces a patch. In an
audit trail it is a permanent record of edits nobody made.

That is not a rare corner. Three of the seven most-used packages emit a patch
for two values that are structurally identical, including the most downloaded
one in the field, and the tables below name them.

## Install

```bash
npm install --save-dev diff-conformance
```

Node 18+. The subjects are not dependencies of this package, so install
whichever ones you want measured:

```bash
npm i -D fast-json-patch just-diff deep-object-diff jsondiffpatch microdiff json-diff-ts rfc6902
```

Adapters load dynamically and are skipped if the package is not installed, so
you can measure one library without installing seven, and the report names what
it did not measure. A report that hides its own gaps is worse than no report.

## Use

```bash
npx diff-conformance                                # detection, false positives, moves
npx diff-conformance all                            # adds round trip and scaling
npx diff-conformance detection round-trip           # pick suites by name
npx diff-conformance all --only microdiff,rfc6902   # pick subjects by name
npx diff-conformance --list                         # what was found, and at which version
```

The report is markdown on stdout and progress goes to stderr, so
`npx diff-conformance all > report.md` gives you a file you can commit and diff
against the next run. Color is applied only when stdout is a terminal, so a
piped report has no escape codes in it.

`--no-isolate` runs every subject in this process. It is faster, and a subject
that exhausts the heap takes the whole run down with it, so the flag is for
debugging rather than for reports.

## Where this earns its place

**Choosing a diff for a state-sync or collaborative-editing loop.** The column
that decides this is the one nobody publishes. A library that emits a patch for
two equal documents turns a poll into a write, and the write into the next
patch, and no amount of detection coverage saves you from that.

**Storing patches as history: audit logs, undo stacks, event streams.** Two of
the suites are about exactly this. A phantom operation becomes a permanent
record of an edit nobody made, and the round trip is the only check that reads
what a patch *says* rather than how big it is. Four of the seven ship an applier
and are measured on it; the other three are skipped rather than failed, because
shipping a diff without a patcher is a legitimate scope decision.

**Your documents are not plain JSON.** Dates out of a database driver, a `Map`
used as an index, a `Set` of tags, `BigInt` ids, class instances out of an ORM,
typed arrays. This is where the field diverges most and where a README is least
likely to tell you the truth, because the failure is silence rather than an
error.

**Bandwidth matters, so patch size matters.** Forty integers rotated by one is
either a single move or forty replacements depending on the library. The moves
suite keeps `ideal` and `positional` in separate columns, because emitting the
positional patch is a scope decision and not a defect, and you should be able to
tell which one you are buying.

**You maintain a diff, a patcher or a serializer.** `defineSubject` puts your
implementation under the same 23 change probes, 14 identity probes and 5 move
probes as the field, and every probe ships the sentence that says why its pair
genuinely differs, so an unfair probe is unfair in public.

**You are pinning or upgrading a diff dependency.** The report resolves and
prints the version of every subject and is produced by a command rather than
typed by hand, so two reports read against each other say what an upgrade
actually changed. Nothing is pinned here on purpose: the thing being measured is
whatever you have installed.

## What it found

Measured on 2026-07-30 against the versions in [`docs/REPORT.md`](docs/REPORT.md),
which is generated by the command above rather than typed by hand.

| subject | missed a real change | reported a phantom one | HTER |
|---|---|---|---|
| just-diff | 8 (34.8%) | 0 (0.0%) | **17.4%** |
| microdiff | 9 (39.1%) | 0 (0.0%) | **19.6%** |
| json-diff-ts | 2 (8.7%) | 6 (42.9%) | **25.8%** |
| rfc6902 | 13 (56.5%) | 0 (0.0%) | **28.3%** |
| deep-object-diff | 14 (60.9%) | 0 (0.0%) | **30.4%** |
| fast-json-patch | 11 (47.8%) | 2 (14.3%) | **31.1%** |
| jsondiffpatch | 11 (47.8%) | 2 (14.3%) | **31.1%** |

Out of 23 detection probes and 14 identity probes, so the two errors are
reported as rates and summarized by their mean. The name comes from biometrics,
where these two are the false non-match and false match rates and the mean is
the **half total error rate**. That field usually quotes an *equal* error rate
instead, the point where the two cross as a decision threshold sweeps, and it
does not apply here: none of these libraries exposes a threshold, so each is a
single operating point rather than a curve. HTER is what biometrics uses when
the operating point is fixed.

Read the first column alone and `json-diff-ts` is far and away the best in the
field: 2 misses where everyone else has 8 to 14. It is the only subject that
sees a change inside a `Map` or a `Set`.

It does not see them. Handed two **identical** Maps it reports a change too:

```js
diff({ v: new Map([["k", 1]]) }, { v: new Map([["k", 1]]) })
// [{ "type": "UPDATE", "key": "v", "value": {}, "oldValue": {} }]
```

The `{}` gives it away. It collapses the Map exactly like everyone else and then
reports UPDATE unconditionally, so it cannot be wrong about a real change and
cannot be right about an unchanged one. A detector that always fires has a
perfect detection rate and no value, and only running both directions can tell
the difference. That is the whole reason this harness exists.

Two more results worth pulling out:

**`fast-json-patch`, handed two identical `Date`s, emits 24 operations.**

```js
compare({ v: new Date("2020-01-01") }, { v: new Date("2020-01-01") })
// [{op:"add",path:"/v/0",value:"2"}, {op:"add",path:"/v/1",value:"0"}, ...]
```

It serializes the Date to its ISO string and diffs it character by character.
Passing the *same* instance twice returns `[]`, so this only appears with
distinct-but-equal Dates, which is exactly what deserializing the same document
twice gives you.

**Nobody reads inside a `Map` or a `Set`.** Six of the seven report nothing at
all for a changed Map value, an added Set member, or a swapped one. In a
JSON-model walker a `Map` presents no enumerable properties, so it looks like
`{}` and a real change is silently dropped. The seventh reports UPDATE on the
containing key whether anything changed or not, which is the same blindness with
the opposite output. Typed arrays are fine, since they are indexable; it is
specifically the keyed collections that vanish.

## When not to use this

Both ends, because a report that only names where it wins is advertising.

**You want to know which library is fastest.** This is not a speed benchmark.
The scaling suite fits an exponent through five noisy points on one machine and
prints the r-squared beside it precisely so that you read an order of magnitude
rather than a ranking. If throughput is your question, write a timing benchmark
with warm-up, repeated trials and a confidence interval, and ask this one only
whether the answers were right.

**You diff plain JSON and it already works.** Most of what fails here fails
outside the JSON model. If your documents come out of `JSON.parse` and stay that
way, with no Dates, no Maps, no class instances and no cycles, the field mostly
agrees with itself, and a handful of assertions over your own real documents
will tell you more than a conformance run will.

**Your question is "are these two the same?" rather than "what changed?"** Then
a deep-equality check or a content hash answers it directly, with fewer moving
parts and none of the failure modes catalogued above. A diff is the expensive
way to compute a boolean.

**You need a diff, not a harness.** This package deliberately ships no diff of
its own. Install a subject: `rfc6902`, the only one whose whole purpose is the
RFC, if that is the format you have to produce; `jsondiffpatch`, the only one
with move detection out of the box; `microdiff` if your inputs can be cyclic,
since it is the only one of the seven that survives that. The tables here are
how you choose between them, not a substitute for choosing.

**You want a certificate.** The probes are 23, 14 and 5, chosen because they are
where this field breaks rather than to cover a specification. A subject that
scores well has passed the probes that exist, and probes get added when
something slips past. Treat a clean row as evidence, not as a guarantee.

## The suites

| suite | question | failure |
|---|---|---|
| `detection` | is a real change reported? | reporting nothing |
| `false-positives` | are two equal values left alone? | reporting anything |
| `moves` | how big is the patch? | more operations than the minimum |
| `round-trip` | does applying the patch give the right value? | a wrong or unpatchable result |
| `scaling` | how does cost grow with depth and width? | superlinear growth, or dying |

**The depth axis reaches 8,192, the width axis 4,000.** Depth is where the range
has to be generous: an engine whose memory is quadratic in depth looks perfectly
linear for a few thousand levels, so a shorter axis certifies a 1.00 depth
exponent for a subject that exhausts a multi-gigabyte heap at twenty thousand. A
range that excludes the failure cannot report the failure. At these depths every
recursive implementation in the field throws `RangeError` before the last two
sizes, which the table records rather than hides.

Default is the first three. `all` runs everything.

**Throwing is never a failure.** A library that refuses a cyclic input is telling
the truth about its scope; one that returns a confident wrong patch is not.
Every suite records `throws` as its own outcome instead of folding it into a
pass or a fail, and every table keeps that column.

**Every probe states why it is fair.** The reason each pair genuinely differs
ships with the data rather than living in prose, because that sentence is the
first thing to attack when reading someone else's benchmark. If a probe is
unfair, it is unfair in public.

**Probes get added when something slips past.** Two of them exist because a diff
engine measured by this harness scored clean and was still wrong: a shared
reference (the same object reachable by two paths) reported under only one of
them, and a `Map` entry inserted ahead of an existing one coming back in the
wrong order, because `set` can only append. Both produce a patch that applies
without complaint and leaves a document that is not the target, which is the
worst failure mode here and the one a detection-only suite cannot see. Of the
seven subjects, `json-diff-ts` gets the second one wrong.

## Two things the harness had to get right first

**Operations are counted per format, not uniformly.** These libraries emit five
incompatible shapes for the same idea: an RFC 6902 operation list, a flat list
of operations in the library's own shape, an object mirroring the input whose
leaves are the changes, a delta with sigil keys and array tags, and a recursive
changes tree. Counting top-level entries scores a four-change mirror patch as
one operation. Each format has its own extractor, checked against real output.

**Subjects run in a capped child process.** `jsondiffpatch` exhausts the heap on
a cyclic input, and `rfc6902` exhausts a 256 MB heap on the scaling suite. An
in-process harness dies with them and loses every unrelated result, and a
try/catch cannot help: by the time the allocator gives up there is nobody left
to write the answer down. So "exhausted the heap" and "never returned" become
recorded outcomes like any other.

The isolation is two-tier, because both obvious strategies are bad. One fork per
subject is fast and loses everything for a subject that dies; one fork per probe
never loses anything and pays a process launch per cell. This forks per suite,
and only when that child dies does it retry that suite one probe at a time to
find out which probe killed it. The common case costs one fork.

## Bring your own

```ts
import { defineSubject, runDetection, runFalsePositives } from "diff-conformance";

const mine = defineSubject({
  name: "mine",
  format: "rfc6902",
  run: (a, b) => myDiff(a, b),
  count: (patch) => (patch as unknown[]).length,
  apply: (patch, a) => myApply(patch, a), // optional, enables round-trip
});

console.log(runFalsePositives(mine).falsePositives);
```

`count` is not boilerplate. It is how the harness knows an empty patch from a
non-empty one, which is the question both correctness suites are built on, so it
has to be exact rather than approximate.

A subject you define is a closure, and a closure cannot cross a process
boundary, so `runDetection` and its siblings run it here rather than in a child.
That is a real limitation and not an oversight: a bring-your-own subject that
exhausts the heap ends your process, exactly as `--no-isolate` does for the
built-in ones. The CLI runs the built-in adapters, which are isolated by
default.

## API

Everything the CLI uses is exported, so a run you script yourself can produce
the same tables.

```ts
// discovery
builtinSubjects(): Promise<{ subjects: Subject[]; missing: string[] }>
defineSubject(subject: Subject): Subject

interface Subject {
  name: string;
  format: "rfc6902" | "flat-ops" | "mirror" | "delta" | "changes-tree";
  run: (a: unknown, b: unknown) => unknown;
  count: (patch: unknown) => number;
  apply?: (patch: unknown, a: unknown) => unknown; // enables round-trip
  source?: string;                                 // "microdiff@1.5.0", for the report
  note?: string;                                   // caveat surfaced in the report
}

// the suites, in this process, each taking the probe list it defaults to
runDetection(subject, probes?: readonly ChangeProbe[]): DetectionResult
runFalsePositives(subject, probes?: readonly IdentityProbe[]): FalsePositiveResult
runMoves(subject, probes?: readonly MoveProbe[]): MoveResult
runRoundTrip(subject, probes?: readonly ChangeProbe[]): RoundTripResult
runScaling(subject, options?: {
  reps?: number;                    // timed repetitions per size, default 7
  depthSizes?: readonly number[];   // default DEPTH_SIZES
  widthSizes?: readonly number[];   // default WIDTH_SIZES
}): ScalingResult

// the suites, in a capped child process. Built-in subjects only, and by NAME:
// the child constructs the subject, because a closure cannot be sent to it.
runIsolated(name: string, suite: IsolatedSuite, options?: {
  memoryMb?: number;    // heap ceiling for the child, default 256
  timeoutMs?: number;   // default 20_000, or 180_000 for scaling
  workerPath?: string;
}): Promise<SuiteResult>

// the probes, each tagged "json" | "beyond-json" | "structural" | "identity"
CHANGE_PROBES / IDENTITY_PROBES / MOVE_PROBES
CHANGE_PROBES_BY_ID / IDENTITY_PROBES_BY_ID / MOVE_PROBES_BY_ID   // Map by id

// markdown, the same sections the CLI prints
reportHeader(subjects, missing): string
reportDetection(results): string
reportFalsePositives(results): string
reportWrongAnswers(detection, falsePositives): string
reportMoves(results): string
reportRoundTrip(results): string
reportScaling(results): string
errorRates(detection, falsePositives): ErrorRates[]
// ErrorRates: { subject, misses, missRate, phantoms, phantomRate, hter }, sorted by hter

// the pieces, if you are assembling something else
attempt(subject, a, b): LocalOutcome     // one comparison, a throw becomes a result
equals(x, y): boolean                    // the round trip's grader, independent of every subject
fitExponent(points): { exponent: number; rSquared: number }
countFlat / countMirror / countDelta / countTree   // the per-format operation counters
DEPTH_SIZES / WIDTH_SIZES / ISOLATED_SUITES / probeIdsFor(suite)
```

The `run*` functions are the unprotected door. Running the false-positive suite
over the whole built-in panel in your own process ends that process, because
`jsondiffpatch` exhausts the heap on the self-cycle probe. `runIsolated` exists
for that, and it is what the CLI calls.

## Known limits, stated rather than hidden

- **The probe mix is hostile to the JSON model on purpose, and the scores
  inherit that.** Of the 23 detection probes, 13 are tagged `beyond-json` (Map,
  Set, TypedArray, Date, RegExp, BigInt, class instances) and 3 are
  `structural` (a cycle, a shared reference, a function-valued property). Seven
  are plain JSON. The identity suite leans the same way: 9 of its 14 are
  `beyond-json`. Two subjects implement RFC 6902, which is defined over JSON
  documents, so part of what their rows measure is a scope decision rather than
  a defect. Every probe carries its tag for exactly this reason, and every suite
  runner takes a probe list, so you can score the field on the subset you ship:

  ```ts
  import { builtinSubjects, CHANGE_PROBES, runDetection } from "diff-conformance";

  const jsonOnly = CHANGE_PROBES.filter((p) => p.tags?.includes("json"));
  const { subjects } = await builtinSubjects();
  for (const s of subjects) console.log(s.name, runDetection(s, jsonOnly).misses);
  ```

- **The scaling exponents have no error bar.** Five sizes per axis, one fit, one
  machine, `performance.now()` around a median of seven repetitions, and nothing
  separating the run from whatever else that machine is doing. The fit is not
  replicated and no confidence interval is computed, so the second digit is not
  defended by anything: two exponents that differ there are not a ranking. The
  r-squared prints beside every one of them so a bad fit is visible. Read linear
  against quadratic, not first place against second.
- **`crashed` and `hung` are relative to the caps.** A child gets 256 MB of heap
  and 20 seconds, or 180 seconds for the scaling suite, and both are
  `IsolateOptions`. A subject sitting near a limit can change verdict on a
  different machine or a different cap. The table records the outcome that was
  observed, not a claim that the library could never finish.
- **HTER weights the two errors equally and your pipeline probably does not.** A
  miss stops a change from propagating; a phantom patch in a sync loop is an
  infinite loop and in an audit trail is a record of an edit nobody made.
  Weighting them properly needs a cost ratio, which is a judgement about your
  system rather than a measurement, so both rates stay in the table and the mean
  is a starting point rather than a verdict.
- **Round trip covers four of the seven.** Three ship no applier, so they are
  skipped rather than failed, and that column is not a comparison across the
  whole panel.
- **The tables here are one run against one set of installed versions.** Nothing
  is pinned, by design: the thing being measured is whatever is in your tree, so
  your run can disagree with this one and the disagreement is the point.

## License

MIT

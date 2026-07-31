## Subjects

| subject          | version                | patch format | ships an applier |
| ---------------- | ---------------------- | ------------ | ---------------- |
| fast-json-patch  | fast-json-patch@3.1.1  | rfc6902      | yes              |
| just-diff        | just-diff@6.0.2        | flat-ops     | no               |
| deep-object-diff | deep-object-diff@1.1.9 | mirror       | no               |
| jsondiffpatch    | jsondiffpatch@0.7.6    | delta        | yes              |
| microdiff        | microdiff@1.5.0        | flat-ops     | no               |
| json-diff-ts     | json-diff-ts@4.10.4    | changes-tree | yes              |
| rfc6902          | rfc6902@5.3.0          | rfc6902      | yes              |

## Detection: a change that happened must be reported

Every probe is a pair of values that genuinely differ. **MISSES** means the
library reported no difference at all, which is a silent wrong answer: the
change never propagates and nothing in the pipeline knows.

`throws` is not a failure. Refusing a type you do not model is honest.

| probe                      | fast-json-patch | just-diff  | deep-object-diff | jsondiffpatch | microdiff  | json-diff-ts | rfc6902    |
| -------------------------- | --------------- | ---------- | ---------------- | ------------- | ---------- | ------------ | ---------- |
| map-value-change           | **MISSES**      | **MISSES** | **MISSES**       | **MISSES**    | **MISSES** | yes          | **MISSES** |
| map-entry-added            | **MISSES**      | **MISSES** | **MISSES**       | **MISSES**    | **MISSES** | yes          | **MISSES** |
| map-key-order              | **MISSES**      | **MISSES** | **MISSES**       | **MISSES**    | **MISSES** | yes          | **MISSES** |
| set-member-added           | **MISSES**      | **MISSES** | **MISSES**       | **MISSES**    | **MISSES** | yes          | **MISSES** |
| set-member-swapped         | **MISSES**      | **MISSES** | **MISSES**       | **MISSES**    | **MISSES** | yes          | **MISSES** |
| typed-array-element        | yes             | yes        | yes              | yes           | yes        | yes          | yes        |
| typed-array-kind           | **MISSES**      | yes        | **MISSES**       | **MISSES**    | **MISSES** | yes          | **MISSES** |
| date-change                | yes             | yes        | **MISSES**       | yes           | yes        | yes          | **MISSES** |
| regexp-source              | **MISSES**      | yes        | **MISSES**       | yes           | yes        | yes          | **MISSES** |
| regexp-flags               | **MISSES**      | yes        | **MISSES**       | yes           | yes        | yes          | **MISSES** |
| bigint-change              | yes             | yes        | yes              | **MISSES**    | yes        | yes          | yes        |
| class-change               | **MISSES**      | **MISSES** | **MISSES**       | **MISSES**    | **MISSES** | **MISSES**   | **MISSES** |
| type-change-obj-to-arr     | yes             | yes        | **MISSES**       | yes           | yes        | yes          | yes        |
| number-to-string           | yes             | yes        | yes              | yes           | yes        | yes          | yes        |
| negative-zero              | **MISSES**      | **MISSES** | **MISSES**       | **MISSES**    | **MISSES** | **MISSES**   | **MISSES** |
| undefined-vs-absent        | yes             | yes        | yes              | **MISSES**    | yes        | yes          | **MISSES** |
| null-vs-undefined          | yes             | yes        | yes              | yes           | yes        | yes          | yes        |
| nested-deep-change         | yes             | yes        | yes              | yes           | yes        | yes          | yes        |
| empty-vs-missing-container | yes             | yes        | **MISSES**       | yes           | yes        | yes          | yes        |
| function-valued-property   | yes             | yes        | yes              | yes           | yes        | yes          | yes        |
| cycle-value-change         | throws          | throws     | throws           | **DIED**      | yes        | throws       | throws     |
| shared-reference-changed   | yes             | yes        | yes              | yes           | yes        | yes          | yes        |
| map-entry-inserted-before  | **MISSES**      | **MISSES** | **MISSES**       | **MISSES**    | **MISSES** | yes          | **MISSES** |

| subject          | misses   |
| ---------------- | -------- |
| fast-json-patch  | 11 of 23 |
| just-diff        | 8 of 23  |
| deep-object-diff | 14 of 23 |
| jsondiffpatch    | 11 of 23 |
| microdiff        | 9 of 23  |
| json-diff-ts     | 2 of 23  |
| rfc6902          | 13 of 23 |

<details><summary>Why each pair is genuinely different</summary>

- `map-value-change`: the value stored under the same Map key changed
- `map-entry-added`: the second Map has an entry the first does not
- `map-key-order`: Map iteration order is observable, so two Maps that iterate differently behave differently
- `set-member-added`: the second Set has a member the first does not
- `set-member-swapped`: the sets have no members in common
- `typed-array-element`: one byte differs
- `typed-array-kind`: same bytes, different element type: Uint8Array and Int8Array read byte 255 as 255 and -1
- `date-change`: the two dates are a day apart
- `regexp-source`: the patterns match different strings
- `regexp-flags`: the second is case insensitive, so it matches strings the first does not
- `bigint-change`: two different integers
- `class-change`: same fields, different class: the two instances answer instanceof differently and carry different methods
- `type-change-obj-to-arr`: an object with a numeric key is not an array
- `number-to-string`: a number is not the string that prints the same
- `negative-zero`: 0 and -0 are distinct IEEE-754 doubles: Object.is tells them apart and 1/x has a different sign
- `undefined-vs-absent`: the key exists in one and not the other, which `in` and Object.keys both report
- `null-vs-undefined`: null is a value and undefined is the absence of one
- `nested-deep-change`: a leaf five levels down changed
- `empty-vs-missing-container`: an empty array is not an empty object
- `function-valued-property`: the numeric field changed; the callback beside it is the same reference on both sides, so it is not the change but the obstacle, and a config object or a component's props routinely carries one
- `cycle-value-change`: same shape, and the one non-cyclic field differs
- `shared-reference-changed`: the same object is reachable by two paths and its field changed, so BOTH paths changed; a patch that mentions only one of them, applied, gives a document that is not the target
- `map-entry-inserted-before`: an entry was inserted ahead of an existing one, and a Map remembers insertion order, so the two Maps are different values; `set` can only append, which is what makes this one worth asking about

</details>

## False positives: a change that did not happen must not be reported

Each probe builds one value twice. The two are structurally identical and are
never the same reference, which is the realistic case: it is what you get from
deserializing the same document twice.

A false positive is worse than a miss in the two uses that dominate this field.
In state sync it is an infinite loop, because every poll produces a patch that
produces a write that produces a patch. In an audit trail it is a permanent
record of edits nobody made.

| identical values         | fast-json-patch | just-diff | deep-object-diff | jsondiffpatch | microdiff | json-diff-ts | rfc6902 |
| ------------------------ | --------------- | --------- | ---------------- | ------------- | --------- | ------------ | ------- |
| plain-object             | ok              | ok        | ok               | ok            | ok        | ok           | ok      |
| array                    | ok              | ok        | ok               | ok            | ok        | ok           | ok      |
| empty-containers         | ok              | ok        | ok               | ok            | ok        | **FALSE +**  | ok      |
| map                      | ok              | ok        | ok               | ok            | ok        | **FALSE +**  | ok      |
| set                      | ok              | ok        | ok               | ok            | ok        | **FALSE +**  | ok      |
| typed-array              | ok              | ok        | ok               | ok            | ok        | **FALSE +**  | ok      |
| date                     | **FALSE +**     | ok        | ok               | ok            | ok        | ok           | ok      |
| regexp                   | ok              | ok        | ok               | **FALSE +**   | ok        | **FALSE +**  | ok      |
| bigint                   | ok              | ok        | ok               | ok            | ok        | ok           | ok      |
| class-instance           | ok              | ok        | ok               | ok            | ok        | ok           | ok      |
| mixed-document           | **FALSE +**     | ok        | ok               | **FALSE +**   | ok        | **FALSE +**  | ok      |
| function-valued-property | ok              | ok        | ok               | ok            | ok        | ok           | ok      |
| self-cycle               | throws          | throws    | throws           | **DIED**      | ok        | throws       | throws  |
| shared-reference         | ok              | ok        | ok               | ok            | ok        | ok           | ok      |

| subject          | false positives |
| ---------------- | --------------- |
| fast-json-patch  | 2 of 14         |
| just-diff        | 0 of 14         |
| deep-object-diff | 0 of 14         |
| jsondiffpatch    | 2 of 14         |
| microdiff        | 0 of 14         |
| json-diff-ts     | 6 of 14         |
| rfc6902          | 0 of 14         |

What they actually emit for two equal values:

- **fast-json-patch** on `date` (24 operations): `[ { op: 'add', path: '/v/0', value: '2' }, { op: 'add', path: '/v/1', value: '0' }, { op: 'add', path: '/v/2', value: '2' }, { op: 'add', path: '/v/3', value: '0' }, { op: 'add', path: '/v/4', value: ...`
- **fast-json-patch** on `mixed-document` (24 operations): `[ { op: 'add', path: '/at/0', value: '2' }, { op: 'add', path: '/at/1', value: '0' }, { op: 'add', path: '/at/2', value: '2' }, { op: 'add', path: '/at/3', value: '1' }, { op: 'add', path: '/at/4', va...`
- **jsondiffpatch** on `regexp` (1 operations): `{ v: [ '/ab+c/gi', '/ab+c/gi' ] }`
- **jsondiffpatch** on `mixed-document` (1 operations): `{ pattern: [ '/^x/i', '/^x/i' ] }`
- **json-diff-ts** on `empty-containers` (2 operations): `[ { type: 'UPDATE', key: 'm', value: Map(0) {}, oldValue: Map(0) {} }, { type: 'UPDATE', key: 's', value: Set(0) {}, oldValue: Set(0) {} } ]`
- **json-diff-ts** on `map` (1 operations): `[ { type: 'UPDATE', key: 'v', value: Map(2) { 'k' => 1, 'j' => { deep: true } }, oldValue: Map(2) { 'k' => 1, 'j' => { deep: true } } } ]`
- **json-diff-ts** on `set` (1 operations): `[ { type: 'UPDATE', key: 'v', value: Set(3) { 1, 2, 3 }, oldValue: Set(3) { 1, 2, 3 } } ]`
- **json-diff-ts** on `typed-array` (1 operations): `[ { type: 'UPDATE', key: 'v', value: Uint8Array(3) [ 1, 2, 3 ], oldValue: Uint8Array(3) [ 1, 2, 3 ] } ]`
- **json-diff-ts** on `regexp` (1 operations): `[ { type: 'UPDATE', key: 'v', value: /ab+c/gi, oldValue: /ab+c/gi } ]`
- **json-diff-ts** on `mixed-document` (4 operations): `[ { type: 'UPDATE', key: 'tags', value: Set(2) { 'a', 'b' }, oldValue: Set(2) { 'a', 'b' } }, { type: 'UPDATE', key: 'index', value: Map(1) { 'k' => [ 1, 2, 3 ] }, oldValue: Map(1) { 'k' => [ 1, 2, 3 ...`

## Both directions at once

A miss and a false positive are both wrong answers, and a library is only as
good as the worse of the two. Reading the detection table alone is the mistake
this harness exists to prevent: a subject that answers *changed* for every
value of some type will top that table for that type while being unable to be
right about an unchanged one.

| subject          | missed a real change | reported a phantom one | HTER  |
| ---------------- | -------------------- | ---------------------- | ----- |
| just-diff        | 8 (34.8%)            | 0 (0.0%)               | 17.4% |
| microdiff        | 9 (39.1%)            | 0 (0.0%)               | 19.6% |
| json-diff-ts     | 2 (8.7%)             | 6 (42.9%)              | 25.8% |
| rfc6902          | 13 (56.5%)           | 0 (0.0%)               | 28.3% |
| deep-object-diff | 14 (60.9%)           | 0 (0.0%)               | 30.4% |
| fast-json-patch  | 11 (47.8%)           | 2 (14.3%)              | 31.1% |
| jsondiffpatch    | 11 (47.8%)           | 2 (14.3%)              | 31.1% |

Ranked by HTER, lowest first. **Rates, not counts**: the two suites have
different numbers of probes, so adding the raw counts would weight each kind
of error by how many probes happen to exist rather than by anything about the
libraries.

The name is borrowed from biometrics, where these are the false non-match and
false match rates and their mean is the half total error rate. The metric that
field usually quotes, the equal error rate, does not apply: an EER is the point
where the two rates cross as a decision threshold sweeps, and none of these
libraries has a threshold to sweep. Each is a single operating point. HTER is
what biometrics uses when the operating point is fixed.

One thing HTER assumes that this domain does not: that the two errors cost the
same. A miss stops a change from propagating, while a phantom patch in a sync
loop is an infinite loop and in an audit trail is a record of an edit that
never happened. Weighting them properly needs a cost ratio, which is a
judgement about your pipeline rather than a measurement, so both rates stay
visible and you can apply your own.

## Move detection: how big is the patch

Operations emitted, lower is better. `ideal` is the minimal patch if the move
is detected; `positional` is what a diff comparing index to index emits.
Matching the positional column is not a failure, it is a scope decision, and
the report keeps the two columns apart so you can tell which is which.

**MISSES** is not a small patch. It means the subject reported nothing for a
pair that genuinely differs, which is the worst answer available rather than
the best one.

| probe                  | ideal | positional | fast-json-patch | just-diff  | deep-object-diff | jsondiffpatch | microdiff  | json-diff-ts | rfc6902    |
| ---------------------- | ----- | ---------- | --------------- | ---------- | ---------------- | ------------- | ---------- | ------------ | ---------- |
| primitive-array-rotate | 1     | 4          | 4               | 4          | 4                | **1**         | 4          | 4            | 2          |
| object-array-swap      | 1     | 2          | 2               | 2          | 2                | 2             | 2          | 2            | 2          |
| insert-at-front        | 1     | 9          | 9               | 9          | 9                | **1**         | 9          | 9            | **1**      |
| long-primitive-rotate  | 1     | 40         | 40              | 40         | 40               | **1**         | 40         | 40           | 2          |
| beyond-json-move       | 1     | 3          | **MISSES**      | **MISSES** | **MISSES**       | **MISSES**    | **MISSES** | 3            | **MISSES** |

| subject          | minimal patches | missed entirely |
| ---------------- | --------------- | --------------- |
| fast-json-patch  | 0 of 5          | 1 of 5          |
| just-diff        | 0 of 5          | 1 of 5          |
| deep-object-diff | 0 of 5          | 1 of 5          |
| jsondiffpatch    | 3 of 5          | 1 of 5          |
| microdiff        | 0 of 5          | 1 of 5          |
| json-diff-ts     | 0 of 5          | 0 of 5          |
| rfc6902          | 1 of 5          | 1 of 5          |

## Round trip: apply the patch and get the right value back

The only suite that reads what a patch *says* rather than how big it is.
Probes the subject already missed are excluded, since an empty patch
trivially restores nothing and counting that twice would double one bug.

| subject         | restored | wrong | threw |
| --------------- | -------- | ----- | ----- |
| fast-json-patch | 6        | 4     | 1     |
| jsondiffpatch   | 9        | 2     | 0     |
| json-diff-ts    | 17       | 2     | 1     |
| rfc6902         | 7        | 1     | 1     |

Where the round trip did not close:

- **fast-json-patch** on `typed-array-element` (wrong): { v: { '0': 1, '1': 9, '2': 3 } }
- **fast-json-patch** on `date-change` (wrong): { v: '2020-01-01T00:00:00.000Z' }
- **fast-json-patch** on `bigint-change` (threw): Do not know how to serialize a BigInt
- **fast-json-patch** on `null-vs-undefined` (wrong): {}
- **fast-json-patch** on `function-valued-property` (wrong): { n: 2 }
- **jsondiffpatch** on `typed-array-element` (wrong): { v: { '0': 1, '1': 9, '2': 3 } }
- **jsondiffpatch** on `null-vs-undefined` (wrong): {}
- **jsondiffpatch** on `cycle-value-change` (crashed): the child process died, in practice by exhausting the heap
- **json-diff-ts** on `null-vs-undefined` (wrong): {}
- **json-diff-ts** on `function-valued-property` (threw): (x) => x + 1 could not be cloned.
- **json-diff-ts** on `map-entry-inserted-before` (wrong): Map(1) { 'b' => 1, '$root': Map(2) { 'a' => 0, 'b' => 1 } }
- **rfc6902** on `null-vs-undefined` (wrong): {}
- **rfc6902** on `function-valued-property` (threw): (x) => x + 1 could not be cloned.

No applier, so not measured: just-diff, deep-object-diff, microdiff.

## Scaling: how cost grows

The slope of log(time) against log(size), so 1.0 is linear and 2.0 quadratic.
The r-squared travels with it on purpose: a poor fit means the cost is not a
clean power law and the exponent should not be quoted on its own. These are
five noisy points on one machine, so read an order of magnitude, not a ranking.

**did not finish** means the subject was still running when the time limit
expired, which is a measurement rather than a gap: it is far slower than the
rest of the field on the same inputs.

| subject          | depth exponent                  | width exponent |
| ---------------- | ------------------------------- | -------------- |
| fast-json-patch  | 0.67 (r2 0.91) (failed at 8192) | 0.59 (r2 0.91) |
| just-diff        | 1.63 (r2 1.00) (failed at 4096) | 0.88 (r2 0.99) |
| deep-object-diff | 1.16 (r2 1.00) (failed at 4096) | 0.74 (r2 0.95) |
| jsondiffpatch    | 0.75 (r2 0.95) (failed at 4096) | 1.36 (r2 0.95) |
| microdiff        | 1.43 (r2 0.98) (failed at 4096) | 0.76 (r2 0.97) |
| json-diff-ts     | 1.51 (r2 1.00) (failed at 4096) | 0.87 (r2 0.98) |
| rfc6902          | **DIED**                        | **DIED**       |

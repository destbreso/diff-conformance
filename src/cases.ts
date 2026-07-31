// The probes.
//
// Three families, and the split is the whole design. `CHANGE_PROBES` are pairs
// that genuinely differ, so silence is the failure. `IDENTITY_PROBES` are pairs
// that are structurally identical, so any output is the failure. `MOVE_PROBES`
// are pairs whose minimal patch is known, so the size of the answer can be
// judged rather than merely recorded.
//
// Every probe states in one sentence why it is fair. That sentence is the first
// thing to attack when reading someone else's benchmark, so it travels with the
// data rather than living in a README.

import type { ChangeProbe, IdentityProbe, MoveProbe } from "./types.js";

class Point {
  constructor(
    public x: number,
    public y: number,
  ) {}
}
class Vector {
  constructor(
    public x: number,
    public y: number,
  ) {}
}

/**
 * One shared callback, used by both sides of the probes below.
 *
 * Deliberately the same reference rather than two separately-created closures.
 * Two distinct closures are genuinely different objects, so a library that
 * reports a change between them is not wrong, and a probe that called that a
 * false positive would be unfair. Sharing the reference removes the ambiguity:
 * the callback is identical by every available notion of sameness, so it is
 * purely an obstacle, which is the thing being tested.
 */
const CALLBACK = (x: number): number => x + 1;

// ---------------------------------------------------------------- detection

export const CHANGE_PROBES: ReadonlyArray<ChangeProbe> = [
  {
    id: "map-value-change",
    a: () => ({ v: new Map([["k", 1]]) }),
    b: () => ({ v: new Map([["k", 2]]) }),
    expectedToDiffer: "the value stored under the same Map key changed",
    tags: ["beyond-json"],
  },
  {
    id: "map-entry-added",
    a: () => ({ v: new Map([["k", 1]]) }),
    b: () => ({
      v: new Map([
        ["k", 1],
        ["j", 9],
      ]),
    }),
    expectedToDiffer: "the second Map has an entry the first does not",
    tags: ["beyond-json"],
  },
  {
    id: "map-key-order",
    a: () => ({
      v: new Map([
        ["a", 1],
        ["b", 2],
      ]),
    }),
    b: () => ({
      v: new Map([
        ["b", 2],
        ["a", 1],
      ]),
    }),
    expectedToDiffer:
      "Map iteration order is observable, so two Maps that iterate differently behave differently",
    tags: ["beyond-json"],
  },
  {
    id: "set-member-added",
    a: () => ({ v: new Set([1, 2]) }),
    b: () => ({ v: new Set([1, 2, 3]) }),
    expectedToDiffer: "the second Set has a member the first does not",
    tags: ["beyond-json"],
  },
  {
    id: "set-member-swapped",
    a: () => ({ v: new Set(["x"]) }),
    b: () => ({ v: new Set(["y"]) }),
    expectedToDiffer: "the sets have no members in common",
    tags: ["beyond-json"],
  },
  {
    id: "typed-array-element",
    a: () => ({ v: new Uint8Array([1, 2, 3]) }),
    b: () => ({ v: new Uint8Array([1, 9, 3]) }),
    expectedToDiffer: "one byte differs",
    tags: ["beyond-json"],
  },
  {
    id: "typed-array-kind",
    a: () => ({ v: new Uint8Array([1, 2, 3]) }),
    b: () => ({ v: new Int8Array([1, 2, 3]) }),
    expectedToDiffer:
      "same bytes, different element type: Uint8Array and Int8Array read byte 255 as 255 and -1",
    tags: ["beyond-json"],
  },
  {
    id: "date-change",
    a: () => ({ v: new Date("2020-01-01T00:00:00Z") }),
    b: () => ({ v: new Date("2020-01-02T00:00:00Z") }),
    expectedToDiffer: "the two dates are a day apart",
    tags: ["beyond-json"],
  },
  {
    id: "regexp-source",
    a: () => ({ v: /abc/g }),
    b: () => ({ v: /xyz/g }),
    expectedToDiffer: "the patterns match different strings",
    tags: ["beyond-json"],
  },
  {
    id: "regexp-flags",
    a: () => ({ v: /abc/g }),
    b: () => ({ v: /abc/gi }),
    expectedToDiffer: "the second is case insensitive, so it matches strings the first does not",
    tags: ["beyond-json"],
  },
  {
    id: "bigint-change",
    a: () => ({ v: 10n }),
    b: () => ({ v: 11n }),
    expectedToDiffer: "two different integers",
    tags: ["beyond-json"],
  },
  {
    id: "class-change",
    a: () => ({ v: new Point(1, 2) }),
    b: () => ({ v: new Vector(1, 2) }),
    expectedToDiffer:
      "same fields, different class: the two instances answer instanceof differently and carry different methods",
    tags: ["beyond-json"],
  },
  {
    id: "type-change-obj-to-arr",
    a: () => ({ v: { 0: "a" } }),
    b: () => ({ v: ["a"] }),
    expectedToDiffer: "an object with a numeric key is not an array",
    tags: ["json"],
  },
  {
    id: "number-to-string",
    a: () => ({ v: 1 }),
    b: () => ({ v: "1" }),
    expectedToDiffer: "a number is not the string that prints the same",
    tags: ["json"],
  },
  {
    id: "negative-zero",
    a: () => ({ v: 0 }),
    b: () => ({ v: -0 }),
    expectedToDiffer:
      "0 and -0 are distinct IEEE-754 doubles: Object.is tells them apart and 1/x has a different sign",
    tags: ["json"],
  },
  {
    id: "undefined-vs-absent",
    a: () => ({ v: undefined }),
    b: () => ({}),
    expectedToDiffer:
      "the key exists in one and not the other, which `in` and Object.keys both report",
    tags: ["json"],
  },
  {
    id: "null-vs-undefined",
    a: () => ({ v: null }),
    b: () => ({ v: undefined }),
    expectedToDiffer: "null is a value and undefined is the absence of one",
    tags: ["json"],
  },
  {
    id: "nested-deep-change",
    a: () => ({ a: { b: { c: { d: [1, 2, { e: "before" }] } } } }),
    b: () => ({ a: { b: { c: { d: [1, 2, { e: "after" }] } } } }),
    expectedToDiffer: "a leaf five levels down changed",
    tags: ["json"],
  },
  {
    id: "empty-vs-missing-container",
    a: () => ({ v: [] }),
    b: () => ({ v: {} }),
    expectedToDiffer: "an empty array is not an empty object",
    tags: ["json"],
  },
  {
    id: "function-valued-property",
    a: () => ({ n: 1, onSave: CALLBACK }),
    b: () => ({ n: 2, onSave: CALLBACK }),
    expectedToDiffer:
      "the numeric field changed; the callback beside it is the same reference on both sides, so " +
      "it is not the change but the obstacle, and a config object or a component's props " +
      "routinely carries one",
    tags: ["structural"],
  },
  {
    id: "cycle-value-change",
    a: () => {
      const o: Record<string, unknown> = { n: 1 };
      o.self = o;
      return o;
    },
    b: () => {
      const o: Record<string, unknown> = { n: 2 };
      o.self = o;
      return o;
    },
    expectedToDiffer: "same shape, and the one non-cyclic field differs",
    tags: ["structural"],
  },
  {
    id: "shared-reference-changed",
    a: () => {
      const shared = { x: 1 };
      return { p: shared, q: shared };
    },
    b: () => {
      const shared = { x: 2 };
      return { p: shared, q: shared };
    },
    expectedToDiffer:
      "the same object is reachable by two paths and its field changed, so BOTH paths " +
      "changed; a patch that mentions only one of them, applied, gives a document that " +
      "is not the target",
    tags: ["structural"],
  },
  {
    id: "map-entry-inserted-before",
    a: () => new Map<string, unknown>([["b", 1]]),
    b: () => new Map<string, unknown>([
      ["a", 0],
      ["b", 1],
    ]),
    expectedToDiffer:
      "an entry was inserted ahead of an existing one, and a Map remembers insertion " +
      "order, so the two Maps are different values; `set` can only append, which is what " +
      "makes this one worth asking about",
    tags: ["beyond-json"],
  },
];

// ----------------------------------------------------------- false positives

/**
 * Each of these builds one value twice. The two are structurally identical and
 * are never the same reference, which is deliberate: passing the same instance
 * twice lets an identity shortcut return an empty patch for the wrong reason,
 * and hides the bug this suite exists to find.
 */
export const IDENTITY_PROBES: ReadonlyArray<IdentityProbe> = [
  { id: "plain-object", about: "a nested plain object", make: () => ({ a: 1, b: { c: [1, 2, 3] } }), tags: ["json"] },
  { id: "array", about: "an array of objects", make: () => [{ id: 1 }, { id: 2 }], tags: ["json"] },
  { id: "empty-containers", about: "empty object, array, Map and Set", make: () => ({ o: {}, a: [], m: new Map(), s: new Set() }), tags: ["beyond-json"] },
  { id: "map", about: "a Map with entries", make: () => ({ v: new Map<unknown, unknown>([["k", 1], ["j", { deep: true }]]) }), tags: ["beyond-json"] },
  { id: "set", about: "a Set with members", make: () => ({ v: new Set([1, 2, 3]) }), tags: ["beyond-json"] },
  { id: "typed-array", about: "a Uint8Array", make: () => ({ v: new Uint8Array([1, 2, 3]) }), tags: ["beyond-json"] },
  {
    id: "date",
    about: "a Date, the case that breaks the most-downloaded package in the field",
    make: () => ({ v: new Date("2020-01-01T00:00:00Z") }),
    tags: ["beyond-json", "identity"],
  },
  { id: "regexp", about: "a RegExp", make: () => ({ v: /ab+c/gi }), tags: ["beyond-json"] },
  { id: "bigint", about: "a BigInt", make: () => ({ v: 123456789012345678901234567890n }), tags: ["beyond-json"] },
  { id: "class-instance", about: "a class instance", make: () => ({ v: new Point(1, 2) }), tags: ["beyond-json"] },
  {
    id: "mixed-document",
    about: "a document mixing every type above",
    make: () => ({
      id: 7,
      at: new Date("2021-06-05T10:00:00Z"),
      tags: new Set(["a", "b"]),
      index: new Map<string, unknown>([["k", [1, 2, 3]]]),
      bytes: new Uint8Array([9, 8, 7]),
      pattern: /^x/i,
      point: new Point(3, 4),
      nested: { deep: { deeper: [null, true, "s"] } },
    }),
    tags: ["beyond-json"],
  },
  {
    id: "function-valued-property",
    about: "a document carrying a callback, the same reference on both sides",
    make: () => ({ n: 1, onSave: CALLBACK }),
    tags: ["structural"],
  },
  {
    id: "self-cycle",
    about: "a value that contains itself",
    make: () => {
      const o: Record<string, unknown> = { n: 1 };
      o.self = o;
      return o;
    },
    tags: ["structural"],
  },
  {
    id: "shared-reference",
    about: "one object reachable by two paths, which is not a cycle",
    make: () => {
      const shared = { v: 1 };
      return { l: shared, r: shared };
    },
    tags: ["structural"],
  },
];

// --------------------------------------------------------------------- moves

/**
 * `positional` is what a diff that compares index to index emits, and it is the
 * honest baseline: a library that has no move detection is not broken, it is
 * scoped differently, and the report says so rather than calling it a failure.
 */
export const MOVE_PROBES: ReadonlyArray<MoveProbe> = [
  {
    id: "primitive-array-rotate",
    about: "four strings rotated by one",
    a: () => ({ v: ["a", "b", "c", "d"] }),
    b: () => ({ v: ["b", "c", "d", "a"] }),
    ideal: 1,
    positional: 4,
  },
  {
    id: "object-array-swap",
    about: "two objects swapped, with no field a caller could nominate as a key",
    a: () => ({ v: [{ n: "x" }, { n: "y" }] }),
    b: () => ({ v: [{ n: "y" }, { n: "x" }] }),
    ideal: 1,
    positional: 2,
  },
  {
    id: "insert-at-front",
    about: "one element prepended to eight",
    a: () => ({ v: [1, 2, 3, 4, 5, 6, 7, 8] }),
    b: () => ({ v: [0, 1, 2, 3, 4, 5, 6, 7, 8] }),
    ideal: 1,
    positional: 9,
  },
  {
    id: "long-primitive-rotate",
    about: "forty integers rotated by one",
    a: () => ({ v: Array.from({ length: 40 }, (_, i) => i) }),
    b: () => {
      const v = Array.from({ length: 40 }, (_, i) => i);
      v.push(v.shift() as number);
      return { v };
    },
    ideal: 1,
    positional: 40,
  },
  {
    id: "beyond-json-move",
    about: "three Sets reordered, where an objectHash callback has nothing to read",
    a: () => ({ v: [new Set([1]), new Set([2]), new Set([3])] }),
    b: () => ({ v: [new Set([2]), new Set([3]), new Set([1])] }),
    ideal: 1,
    positional: 3,
  },
];

export const CHANGE_PROBES_BY_ID = new Map(CHANGE_PROBES.map((p) => [p.id, p]));
export const IDENTITY_PROBES_BY_ID = new Map(IDENTITY_PROBES.map((p) => [p.id, p]));
export const MOVE_PROBES_BY_ID = new Map(MOVE_PROBES.map((p) => [p.id, p]));

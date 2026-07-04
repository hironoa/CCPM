import assert from "node:assert/strict";
import test from "node:test";

import {
  compareRevision,
  incrementRevision,
  revisionIncludes,
} from "./revision.ts";

test("包含、同値、同時を区別する", () => {
  assert.equal(compareRevision({ a: 2, b: 1 }, { a: 1, b: 1 }), "after");
  assert.equal(compareRevision({ a: 1 }, { a: 1 }), "equal");
  assert.equal(compareRevision({ a: 2 }, { b: 2 }), "concurrent");
  assert.equal(compareRevision({ a: 1 }, { a: 2 }), "before");
});

test("リビジョンを入力変更なしで増分する", () => {
  const source = { a: 1 };
  assert.deepEqual(incrementRevision(source, "b"), { a: 1, b: 1 });
  assert.deepEqual(source, { a: 1 });
  assert.equal(revisionIncludes({ a: 2, b: 1 }, { a: 2 }), true);
  assert.equal(revisionIncludes({ a: 1 }, { a: 2 }), false);
});

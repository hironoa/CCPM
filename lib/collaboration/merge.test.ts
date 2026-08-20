import assert from "node:assert/strict";
import test from "node:test";

import type { CollaborationOperation } from "./types.ts";
import { applyOperations, type CollaborationData } from "./merge.ts";

const operation = (
  operationId: string,
  deviceId: string,
  deviceSequence: number,
  changes: Record<string, unknown>,
  overrides: Partial<CollaborationOperation> = {},
): CollaborationOperation => ({
  operationId,
  scope: { kind: "project", projectId: "p1" },
  actorId: deviceId,
  deviceId,
  deviceSequence,
  baseRevision: {},
  entityType: "task",
  entityId: "t1",
  action: "update",
  changes,
  createdAt: "2026-07-05T00:00:00.000Z",
  ...overrides,
});

test("同じ項目の同時更新は両候補を保持する", () => {
  const result = applyOperations(
    { task: { t1: { name: "before" } } },
    [operation("op-a", "a", 1, { name: "A" }), operation("op-b", "b", 1, { name: "B" })],
  );
  assert.equal(result.conflicts.length, 1);
  assert.deepEqual(result.conflicts[0].operationIds, ["op-a", "op-b"]);
  assert.equal(result.conflicts[0].candidates[0].actorId, "a");
  assert.equal(result.data.task.t1.name, "A");
});

test("同一タスクの別項目と別タスクは競合しない", () => {
  const result = applyOperations(
    { task: { t1: { name: "old", progress: 0 }, t2: { name: "other" } } },
    [
      operation("op-a", "a", 1, { name: "new" }),
      operation("op-b", "b", 1, { progress: 50 }),
      operation("op-c", "c", 1, { name: "changed" }, { entityId: "t2" }),
    ],
  );
  assert.equal(result.conflicts.length, 0);
  assert.deepEqual(result.data.task.t1, { name: "new", progress: 50 });
  assert.equal(result.data.task.t2.name, "changed");
});

test("因果的に後の更新は競合せず上書きする", () => {
  const result = applyOperations<CollaborationData>({}, [
    operation("op-a", "a", 1, { name: "A" }),
    operation("op-b", "b", 1, { name: "B" }, { baseRevision: { a: 1 } }),
  ]);
  assert.equal(result.conflicts.length, 0);
  assert.equal(result.data.task.t1.name, "B");
});

test("端末連番が小さい後続更新を古い別端末操作で上書きしない", () => {
  const result = applyOperations<CollaborationData>({}, [
    operation("op-old", "b", 49, { name: "old" }, {
      baseRevision: { a: 3, b: 46 },
    }),
    operation("op-new", "a", 13, { name: "new" }, {
      baseRevision: { a: 10, b: 49 },
    }),
  ]);
  assert.equal(result.conflicts.length, 0);
  assert.equal(result.data.task.t1.name, "new");
});

test("削除後の遅延更新を拒否し、重複操作を一度だけ適用する", () => {
  const deletion = operation("op-delete", "a", 2, {}, {
    action: "delete",
    baseRevision: { a: 1 },
  });
  const delayed = operation("op-old", "b", 1, { name: "late" });
  const result = applyOperations({ task: { t1: { name: "old" } } }, [deletion, delayed, delayed]);
  assert.equal(result.data.task.t1, undefined);
  assert.equal(result.appliedOperationIds.size, 2);
});

test("集合差分とコメント追記を決定的に適用する", () => {
  const result = applyOperations(
    { task: { t1: { predecessors: ["x"], comments: [] } } },
    [
      operation("op-a", "a", 1, {
        predecessors: { add: ["y"], remove: ["x"] },
        comments: [{ id: "c1", body: "hello" }],
      }),
      operation("op-b", "b", 1, { comments: [{ id: "c1", body: "hello" }] }),
    ],
  );
  assert.deepEqual(result.data.task.t1.predecessors, ["y"]);
  assert.deepEqual(result.data.task.t1.comments, [{ id: "c1", body: "hello" }]);
});

test("競合候補の解決操作は競合を閉じて選択値を採用する", () => {
  const result = applyOperations(
    { task: { t1: { name: "before" } } },
    [
      operation("op-a", "a", 1, { name: "A" }),
      operation("op-b", "b", 1, { name: "B" }),
      operation("op-resolve", "c", 1, { name: "B" }, {
        action: "resolve",
        baseRevision: { a: 1, b: 1 },
        generation: 1,
      }),
    ],
  );
  assert.equal(result.data.task.t1.name, "B");
  assert.deepEqual(result.conflicts, []);
});

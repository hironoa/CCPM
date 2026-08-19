import assert from "node:assert/strict";
import test from "node:test";

import { createUpdateOperation, createOperation } from "./operation-factory.ts";

const context = {
  actorId: "u1", deviceId: "d1", deviceSequence: 3,
  revision: { d1: 2 }, scope: { kind: "project" as const, projectId: "p1" },
  now: "2026-07-05T00:00:00.000Z", operationId: "op-3",
};

test("predecessorsをadd/removeへ変換する", () => {
  const op = createUpdateOperation(
    context, "task", "t1",
    { predecessors: ["t1", "t2"] },
    { predecessors: ["t1", "t3"] },
  );
  assert.deepEqual(op.changes.predecessors, { add: ["t3"], remove: ["t2"] });
});

test("resourcePredecessorsをadd/removeへ変換する", () => {
  const op = createUpdateOperation(
    context, "task", "t1",
    { resourcePredecessors: ["t1", "t2"] },
    { resourcePredecessors: ["t1", "t3"] },
  );
  assert.deepEqual(op.changes.resourcePredecessors, { add: ["t3"], remove: ["t2"] });
});

test("計算項目と個人表示設定を操作へ含めない", () => {
  const op = createUpdateOperation(
    context, "task", "t1",
    { name: "old", isCritical: false, isExpanded: false },
    { name: "new", isCritical: true, isExpanded: true },
  );
  assert.deepEqual(op.changes, { name: "new" });
});

test("workspace操作はprojectとglobalUserを識別する", () => {
  const workspace = { ...context, scope: { kind: "workspace" as const } };
  assert.deepEqual(
    createOperation(workspace, "project", "p2", "create", { name: "P2" }).scope,
    { kind: "workspace" },
  );
  assert.equal(
    createOperation(workspace, "globalUser", "u2", "delete", {}).entityType,
    "globalUser",
  );
});

test("現在の同期世代を操作へ記録する", () => {
  const op = createOperation({ ...context, generation: 3 }, "task", "t1", "update", { name: "new" });
  assert.equal(op.generation, 3);
});

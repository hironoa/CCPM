import assert from "node:assert/strict";
import test from "node:test";

import type { CollaborationOperation } from "./types.ts";
import {
  editingFieldKey,
  partitionRemoteOperations,
  taskFieldsForEditor,
} from "./editing-guard.ts";

const operation = (
  operationId: string,
  entityId: string,
  changes: Record<string, unknown>,
): CollaborationOperation => ({
  operationId,
  scope: { kind: "project", projectId: "p1" },
  actorId: "u1",
  deviceId: "d1",
  deviceSequence: 1,
  baseRevision: {},
  entityType: "task",
  entityId,
  action: "update",
  changes,
  createdAt: "2026-07-05T00:00:00.000Z",
});

test("編集中項目を変更するremote操作だけ保留する", () => {
  const result = partitionRemoteOperations(
    [
      operation("op-name", "t1", { name: "remote" }),
      operation("op-progress", "t1", { progress: 50 }),
      operation("op-other", "t2", { name: "other" }),
    ],
    new Set([editingFieldKey("task", "t1", "name")]),
  );
  assert.deepEqual(result.deferred.map((item) => item.operationId), ["op-name"]);
  assert.deepEqual(result.immediate.map((item) => item.operationId), ["op-progress", "op-other"]);
});

test("編集終了後は保留操作を即時適用側へ戻す", () => {
  const result = partitionRemoteOperations(
    [operation("op-name", "t1", { name: "remote" })],
    new Set(),
  );
  assert.equal(result.deferred.length, 0);
  assert.equal(result.immediate.length, 1);
});

test("WBSとガントの表示列を共有taskフィールドへ対応付ける", () => {
  assert.deepEqual(taskFieldsForEditor("wbs", "assignee"), ["resourceId"]);
  assert.deepEqual(taskFieldsForEditor("wbs", "startDate"), ["manualStartDate"]);
  assert.deepEqual(taskFieldsForEditor("gantt", "progress"), ["progress", "status"]);
  assert.deepEqual(taskFieldsForEditor("gantt", "remaining"), ["remainingDuration"]);
});

test("WBS見積セルの編集中は印だけの遠隔確定も保留する", () => {
  const fields = new Set(taskFieldsForEditor("wbs", "duration").map((field) => editingFieldKey("task", "t1", field)));
  const result = partitionRemoteOperations([operation("confirm", "t1", { isUnestimated: null })], fields);
  assert.equal(result.deferred.length, 1);
});

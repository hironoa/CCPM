import assert from "node:assert/strict";
import test from "node:test";

import type { CollaborationOperation, CollaborationScope } from "./types.ts";
import {
  createOutboxAuditJson,
  createOperationOutbox,
  flushPendingOperations,
  partitionPendingByGeneration,
  type OutboxDatabase,
  type OutboxRecord,
} from "./outbox.ts";

class MemoryDatabase implements OutboxDatabase {
  records = new Map<string, OutboxRecord>();
  async put(record: OutboxRecord) { this.records.set(record.operation.operationId, structuredClone(record)); }
  async list(scopeKey: string) { return [...this.records.values()].filter((record) => record.scopeKey === scopeKey); }
  async markSent(operationId: string) {
    const record = this.records.get(operationId);
    if (record) record.status = "sent";
  }
  async deleteGeneration(scopeKey: string, generation: number) {
    let count = 0;
    for (const [id, record] of this.records) {
      if (record.scopeKey === scopeKey && (record.operation.generation ?? 0) === generation) {
        this.records.delete(id);
        count += 1;
      }
    }
    return count;
  }
}

const scope: CollaborationScope = { kind: "project", projectId: "p1" };
const operation: CollaborationOperation = {
  operationId: "op-1",
  scope,
  actorId: "u1",
  deviceId: "d1",
  deviceSequence: 1,
  baseRevision: {},
  entityType: "task",
  entityId: "t1",
  action: "update",
  changes: { name: "new" },
  createdAt: "2026-07-05T00:00:00.000Z",
};

test("outbox保存後・共有ログ前の再起動では操作を再送する", async () => {
  const database = new MemoryDatabase();
  const first = createOperationOutbox(database);
  await first.enqueue(operation);

  const restarted = createOperationOutbox(database);
  const appended: string[] = [];
  await flushPendingOperations(restarted, scope, async (operations) => {
    appended.push(...operations.map((item) => item.operationId));
  });
  assert.deepEqual(appended, ["op-1"]);
  assert.deepEqual(await restarted.listPending(scope), []);
});

test("共有ログ後・送信済み更新前の再起動でもoperationIdで冪等になる", async () => {
  const database = new MemoryDatabase();
  const outbox = createOperationOutbox(database);
  await outbox.enqueue(operation);
  const sharedLog = new Set<string>();

  await assert.rejects(
    flushPendingOperations(outbox, scope, async (operations) => {
      operations.forEach((item) => sharedLog.add(item.operationId));
      throw new Error("crash before markSent");
    }),
  );
  await flushPendingOperations(createOperationOutbox(database), scope, async (operations) => {
    operations.forEach((item) => sharedLog.add(item.operationId));
  });
  assert.deepEqual([...sharedLog], ["op-1"]);
});

test("workspaceとprojectの未送信操作を分離し、世代を破棄する", async () => {
  const database = new MemoryDatabase();
  const outbox = createOperationOutbox(database);
  await outbox.enqueue({ ...operation, generation: 2 });
  await outbox.enqueue({ ...operation, operationId: "op-w", scope: { kind: "workspace" } });
  assert.equal((await outbox.listPending(scope)).length, 1);
  assert.equal(await outbox.discardGeneration(scope, 2), 1);
});

test("現在snapshotより古い世代のoutboxを送信対象から分離する", () => {
  const pending = [
    { ...operation, operationId: "old", generation: 1 },
    { ...operation, operationId: "current", generation: 2 },
  ];
  const result = partitionPendingByGeneration(pending, 2);
  assert.deepEqual(result.stale.map((item) => item.operationId), ["old"]);
  assert.deepEqual(result.sendable.map((item) => item.operationId), ["current"]);
});

test("未送信操作を監査JSONへ出力する", () => {
  const json = createOutboxAuditJson(scope, [{ ...operation, generation: 1 }], "2026-07-05T00:00:00.000Z");
  const audit = JSON.parse(json);
  assert.equal(audit.schemaVersion, 1);
  assert.deepEqual(audit.scope, scope);
  assert.equal(audit.operations[0].operationId, "op-1");
});

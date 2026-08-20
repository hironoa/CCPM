import assert from "node:assert/strict";
import test from "node:test";

import { appendCollaborativeVersion, createRestoreOperations, type CollaborativeVersion } from "./history.ts";
import type { OperationContext } from "./operation-factory.ts";

test("operationIdで履歴を重複排除し最大50件に保つ", () => {
  let versions: CollaborativeVersion<Record<string, never>>[] = Array.from({ length: 50 }, (_, index) => ({
    id: `v-${index}`, timestamp: String(index), author: "u", message: "change", data: {},
    operationIds: [`op-${index}`], revision: { d1: index },
  }));
  versions = appendCollaborativeVersion(versions, { id: "new", timestamp: "51", author: "u", message: "new", data: {}, operationIds: ["op-new"], revision: { d1: 51 } });
  assert.equal(versions.length, 50);
  assert.equal(appendCollaborativeVersion(versions, { ...versions[49], id: "duplicate" }).length, 50);
});

test("復元を全量上書きではなくentity差分操作へ変換する", () => {
  const context: OperationContext = { actorId: "u", deviceId: "d", deviceSequence: 1, revision: {}, scope: { kind: "project", projectId: "p" }, now: "2026-07-05T00:00:00.000Z", operationId: "restore" };
  const operations = createRestoreOperations(
    context, "task",
    { t1: { name: "now" }, t2: { name: "remove" } },
    { t1: { name: "past" }, t3: { name: "restore" } },
  );
  assert.deepEqual(operations.map((operation) => operation.action).sort(), ["create", "delete", "update"]);
});

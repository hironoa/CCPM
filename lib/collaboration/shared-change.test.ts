import assert from "node:assert/strict";
import test from "node:test";

import type { CollaborativePersistenceAdapter } from "../storage/collaborative-types.ts";
import type { PersistenceAdapter } from "../storage/types.ts";
import { applyProjectOperations, applyWorkspaceOperations, commitProjectChange, commitWorkspaceChange, createConflictResolutionOperation, diffProjectData } from "./shared-change.ts";
import type { OperationOutbox } from "./outbox.ts";

const baseAdapter = (): PersistenceAdapter => ({
  id: "local", name: "local", description: "local", isReady: () => true,
  listProjects: async () => [], loadProject: async () => null,
  saveProject: async () => undefined, deleteProject: async () => undefined,
  loadGlobalUsers: async () => [], saveGlobalUsers: async () => undefined,
});

const collaborativeAdapter = (): CollaborativePersistenceAdapter => ({
  ...baseAdapter(), supportsCollaboration: true,
  listHeads: async () => [], readOperations: async () => [],
  appendOperations: async () => ({
    deviceId: "d1", deviceSequence: 1, revision: {}, segment: 1,
    operationCount: 0, updatedAt: "",
  }),
  listSnapshots: async () => [], writeSnapshot: async () => undefined,
});

const context = {
  actorId: "u1", deviceId: "d1", nextSequence: () => 1,
  revision: {}, projectId: "p1", now: "2026-07-05T00:00:00.000Z",
};

test("プロジェクトpayload差分をcreate・update・delete操作へ変換する", () => {
  let sequence = 0;
  const operations = diffProjectData(
    { ...context, nextSequence: () => ++sequence },
    { tasks: [{ id: "t1", name: "old" }, { id: "t2", name: "delete" }], resources: [] },
    { tasks: [{ id: "t1", name: "new" }, { id: "t3", name: "create" }], resources: [] },
  );
  assert.deepEqual(operations.map((item) => [item.entityId, item.action]), [
    ["t1", "update"], ["t2", "delete"], ["t3", "create"],
  ]);
  assert.deepEqual(operations.map((item) => item.deviceSequence), [1, 2, 3]);
});

test("共同編集時はproject JSONを書かずoutboxへ保存する", async () => {
  const adapter = collaborativeAdapter();
  let legacySaves = 0;
  adapter.saveProject = async () => { legacySaves += 1; };
  const queued: string[] = [];
  const outbox: OperationOutbox = {
    enqueue: async (operation) => { queued.push(operation.operationId); },
    listPending: async () => [], markSent: async () => undefined,
    discardGeneration: async () => 0,
  };
  await commitProjectChange({ adapter, outbox, context, projectName: "P1", before: { tasks: [] }, after: { tasks: [{ id: "t1", name: "new" }] } });
  assert.equal(legacySaves, 0);
  assert.equal(queued.length, 1);
});

test("非共同編集時は従来どおりproject JSONへ保存する", async () => {
  const adapter = baseAdapter();
  let saved: unknown;
  adapter.saveProject = async (_id, _name, data) => { saved = data; };
  await commitProjectChange({
    adapter,
    outbox: { enqueue: async () => undefined, listPending: async () => [], markSent: async () => undefined, discardGeneration: async () => 0 },
    context,
    projectName: "P1", before: {}, after: { tasks: [] },
  });
  assert.deepEqual(saved, { tasks: [] });
});

test("remote操作をproject payloadへ適用する", () => {
  const operations = diffProjectData(
    context,
    { tasks: [{ id: "t1", name: "old" }], resources: [] },
    { tasks: [{ id: "t1", name: "new" }], resources: [{ id: "r1", name: "Alice" }] },
  );
  const result = applyProjectOperations(
    { tasks: [{ id: "t1", name: "old" }], resources: [] },
    operations,
  );
  assert.deepEqual(result.data.tasks, [{ id: "t1", name: "new" }]);
  assert.deepEqual(result.data.resources, [{ id: "r1", name: "Alice" }]);
  assert.deepEqual(result.conflicts, []);
});

test("workspace変更を共同編集outboxへ保存する", async () => {
  const queued: string[] = [];
  const outbox: OperationOutbox = {
    enqueue: async (operation) => { queued.push(`${operation.scope.kind}:${operation.entityType}:${operation.action}`); },
    listPending: async () => [], markSent: async () => undefined, discardGeneration: async () => 0,
  };
  await commitWorkspaceChange({
    adapter: collaborativeAdapter(),
    outbox,
    actorId: "u1", deviceId: "d1", deviceSequence: 1, revision: {},
    entityType: "project", entityId: "p1", action: "create", changes: { name: "P1" },
  });
  assert.deepEqual(queued, ["workspace:project:create"]);
});

test("workspace remote操作をプロジェクト一覧へ反映する", async () => {
  const outbox: OperationOutbox = { enqueue: async () => undefined, listPending: async () => [], markSent: async () => undefined, discardGeneration: async () => 0 };
  const operation = await commitWorkspaceChange({
    adapter: collaborativeAdapter(), outbox,
    actorId: "u1", deviceId: "d1", deviceSequence: 1, revision: {},
    entityType: "project", entityId: "p2", action: "create", changes: { name: "P2" },
  });
  const workspace: { projects: Array<{ id: string; name: string }>; globalUsers: Array<{ id: string }> } = {
    projects: [{ id: "p1", name: "P1" }], globalUsers: [],
  };
  const result = applyWorkspaceOperations(workspace, [operation!]);
  assert.deepEqual(result.data.projects, [{ id: "p1", name: "P1" }, { id: "p2", name: "P2" }]);
});

test("選択した競合候補をresolve操作へ変換する", () => {
  const operation = createConflictResolutionOperation({
    conflict: {
      conflictId: "conflict-1", entityType: "task", entityId: "t1", field: "name",
      operationIds: ["op-a", "op-b"], candidates: [{ operationId: "op-a", value: "A" }, { operationId: "op-b", value: "B" }],
      provisionalValue: "A", resolutionGeneration: 0,
    },
    selectedOperationId: "op-b",
    context: { ...context, nextSequence: () => 3 },
  });
  assert.equal(operation.action, "resolve");
  assert.deepEqual(operation.changes, { name: "B" });
  assert.equal(operation.generation, 1);
});

test("未見積もりの付与と項目削除をJSON通信後も差分・マージできる", () => {
  let sequence = 0;
  const context = { actorId: "u1", deviceId: "d1", projectId: "p1", revision: {}, nextSequence: () => ++sequence };
  const before = { tasks: [{ id: "a", duration: 8 }] };
  const marked = { tasks: [{ id: "a", duration: 8, isUnestimated: true }] };
  const add = diffProjectData(context, before, marked);
  assert.equal(add.length, 1);
  assert.equal(add[0].changes.isUnestimated, true);
  const added = applyProjectOperations(before, JSON.parse(JSON.stringify(add)));
  assert.deepEqual(added.data.tasks, marked.tasks);
  for (const cleared of [before, { tasks: [{ id: "a", duration: 8, isUnestimated: undefined }] }]) {
    const remove = diffProjectData(context, marked, cleared);
    assert.equal(remove.length, 1);
    assert.equal(remove[0].changes.isUnestimated, null);
    const result = applyProjectOperations(marked, JSON.parse(JSON.stringify(remove)));
    assert.deepEqual(result.data.tasks, before.tasks);
  }
});

test("未見積もりの削除と付与の同時変更は競合になり、削除の選択を通信できる", () => {
  let sequence = 0;
  const context = { actorId: "u1", deviceId: "d1", projectId: "p1", revision: {}, nextSequence: () => ++sequence };
  const before = { tasks: [{ id: "a", isUnestimated: true }] };
  const remove = diffProjectData(context, before, { tasks: [{ id: "a" }] })[0];
  const add = { ...remove, operationId: "other", deviceId: "d2", changes: { isUnestimated: true } };
  const result = applyProjectOperations(before, JSON.parse(JSON.stringify([remove, add])));
  assert.equal(result.conflicts.length, 1);
  assert.equal(result.conflicts[0].field, "isUnestimated");
  const resolve = createConflictResolutionOperation({ conflict: result.conflicts[0], selectedOperationId: remove.operationId,
    context: { ...context, revision: result.revision } });
  const resolved = applyProjectOperations(before, JSON.parse(JSON.stringify([remove, add, resolve])));
  assert.deepEqual(resolved.data.tasks, [{ id: "a" }]);
  assert.equal(resolved.conflicts.length, 0);
});

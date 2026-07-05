import assert from "node:assert/strict";
import test from "node:test";

import type { CollaborationOperation, ProjectSnapshot } from "../collaboration/types.ts";
import {
  CollaborativeFileStorageAdapter,
  type CollaborationFileStore,
} from "./collaborative-file-adapter.ts";
import type { PersistenceAdapter } from "./types.ts";
import { createOperationOutbox, flushPendingOperations, type OutboxDatabase, type OutboxRecord } from "../collaboration/outbox.ts";
import { commitProjectChange } from "../collaboration/shared-change.ts";

class MemoryFileStore implements CollaborationFileStore {
  files = new Map<string, string>();
  async read(path: string) { return this.files.get(path) ?? null; }
  async write(path: string, content: string) { this.files.set(path, content); }
  async list(prefix: string) { return [...this.files.keys()].filter((path) => path.startsWith(prefix)); }
  async remove(path: string) { this.files.delete(path); }
}

const baseAdapter: PersistenceAdapter = {
  id: "fake", name: "fake", description: "fake", isReady: () => true,
  listProjects: async () => [], loadProject: async () => null,
  saveProject: async () => undefined, deleteProject: async () => undefined,
  loadGlobalUsers: async () => [], saveGlobalUsers: async () => undefined,
};

const operation = (sequence: number): CollaborationOperation => ({
  operationId: `op-${sequence}`,
  scope: { kind: "project", projectId: "p1" },
  actorId: "u1",
  deviceId: "d1",
  deviceSequence: sequence,
  baseRevision: { d1: sequence - 1 },
  entityType: "task",
  entityId: "t1",
  action: "update",
  changes: { progress: sequence },
  createdAt: "2026-07-05T00:00:00.000Z",
});

test("端末別ログを書いてheadから差分を再読込する", async () => {
  const files = new MemoryFileStore();
  const adapter = new CollaborativeFileStorageAdapter(baseAdapter, files, "d1");
  const head = await adapter.appendOperations({ kind: "project", projectId: "p1" }, [operation(1)]);
  assert.equal(head.deviceSequence, 1);
  assert.deepEqual(await adapter.readOperations({ kind: "project", projectId: "p1" }, {}), [operation(1)]);
  assert.equal((await adapter.listHeads({ kind: "project", projectId: "p1" })).length, 1);
});

test("100操作を超えたら次の不変segmentへ切り替える", async () => {
  const files = new MemoryFileStore();
  const adapter = new CollaborativeFileStorageAdapter(baseAdapter, files, "d1");
  await adapter.appendOperations(
    { kind: "project", projectId: "p1" },
    Array.from({ length: 101 }, (_, index) => operation(index + 1)),
  );
  assert.equal([...files.files.keys()].some((path) => path.endsWith("d1_000002.json")), true);
});

test("破損ログと空segmentを無視し、snapshotを別名保存する", async () => {
  const files = new MemoryFileStore();
  files.files.set("changes/project_p1/d2_000001.json", "broken");
  files.files.set("changes/project_p1/d3_000001.json", "[]");
  const adapter = new CollaborativeFileStorageAdapter(baseAdapter, files, "d1");
  assert.deepEqual(await adapter.readOperations({ kind: "project", projectId: "p1" }, {}), []);

  const base: ProjectSnapshot = {
    snapshotId: "s1", projectId: "p1", schemaVersion: 2, syncGeneration: 1,
    revision: {}, appliedOperationIds: [], data: {}, createdAt: "2026-07-05T00:00:00.000Z",
  };
  await adapter.writeSnapshot(base);
  await adapter.writeSnapshot({ ...base, snapshotId: "s2" });
  assert.equal((await adapter.listSnapshots("p1")).length, 2);
});

test("共有変更をoutboxからflushするとchangesフォルダへログを作る", async () => {
  const files = new MemoryFileStore();
  const adapter = new CollaborativeFileStorageAdapter(baseAdapter, files, "d1");
  const records = new Map<string, OutboxRecord>();
  const database: OutboxDatabase = {
    put: async (record) => { records.set(record.operation.operationId, record); },
    list: async (scopeKey) => Array.from(records.values()).filter((record) => record.scopeKey === scopeKey),
    markSent: async (operationId) => { const record = records.get(operationId); if (record) record.status = "sent"; },
    deleteGeneration: async () => 0,
  };
  const outbox = createOperationOutbox(database);
  await commitProjectChange({
    adapter, outbox,
    context: { actorId: "u1", deviceId: "d1", nextSequence: () => 1, revision: {}, projectId: "p1" },
    projectName: "P1", before: { tasks: [] }, after: { tasks: [{ id: "t1", name: "Task" }] },
  });
  await flushPendingOperations(outbox, { kind: "project", projectId: "p1" }, async (operations) => {
    await adapter.appendOperations({ kind: "project", projectId: "p1" }, operations);
  });
  assert.equal(files.files.has("changes/project_p1/d1_000001.json"), true);
  assert.equal(files.files.has("changes/project_p1/d1_head.json"), true);
});

test("snapshot整理はプロジェクト全体で新しい3世代を保持する", async () => {
  const files = new MemoryFileStore();
  const adapter = new CollaborativeFileStorageAdapter(baseAdapter, files, "d1");
  const base: ProjectSnapshot = {
    snapshotId: "s1", projectId: "p1", schemaVersion: 2, syncGeneration: 1,
    revision: {}, appliedOperationIds: [], data: {}, createdAt: "2026-07-01T00:00:00.000Z",
  };
  for (let generation = 1; generation <= 4; generation += 1) {
    await adapter.writeSnapshot({
      ...base,
      snapshotId: `s${generation}`,
      syncGeneration: generation,
      createdAt: `2026-07-0${generation}T00:00:00.000Z`,
    });
  }
  assert.equal(await adapter.pruneSnapshots("p1", 3), 1);
  assert.deepEqual((await adapter.listSnapshots("p1")).map((item) => item.snapshotId).sort(), ["s2", "s3", "s4"]);
  assert.equal(await adapter.getSyncGeneration("p1"), 4);
});

test("旧project JSONをバックアップして共同編集snapshotへ移行する", async () => {
  const files = new MemoryFileStore();
  const legacyAdapter: PersistenceAdapter = {
    ...baseAdapter,
    listProjects: async () => [{ id: "p1", name: "Legacy" }],
    loadProject: async () => ({ tasks: [{ id: "t1", name: "Task", isExpanded: true }], resources: [] }),
    loadGlobalUsers: async () => [],
  };
  const adapter = new CollaborativeFileStorageAdapter(legacyAdapter, files, "d1");
  const plan = await adapter.planLegacyMigration("p1");
  assert.ok(plan);
  await adapter.executeLegacyMigration(plan!);
  assert.equal(files.files.has("backups/project_p1.json"), true);
  assert.equal(files.files.has("snapshots/project_p1/migration-p1.json"), true);
  assert.equal(files.files.has("collaboration_format.json"), true);
});

test("90日経過して2世代のsnapshotに包含されたログだけを整理する", async () => {
  const files = new MemoryFileStore();
  const adapter = new CollaborativeFileStorageAdapter(baseAdapter, files, "d1");
  const oldOperation = { ...operation(1), createdAt: "2026-01-01T00:00:00.000Z" };
  files.files.set("changes/project_p1/d1_000001.json", JSON.stringify([oldOperation]));
  const snapshotBase: ProjectSnapshot = {
    snapshotId: "s1", projectId: "p1", schemaVersion: 2, syncGeneration: 1,
    revision: { d1: 1 }, appliedOperationIds: [oldOperation.operationId], data: {}, createdAt: "2026-04-02T00:00:00.000Z",
  };
  await adapter.writeSnapshot(snapshotBase);
  await adapter.writeSnapshot({ ...snapshotBase, snapshotId: "s2", syncGeneration: 2, createdAt: "2026-04-03T00:00:00.000Z" });
  assert.equal(await adapter.collectProjectLogs("p1", { hasLocalPendingOutbox: false, now: new Date("2026-07-05T00:00:00.000Z") }), 1);
  assert.equal(files.files.has("changes/project_p1/d1_000001.json"), false);
});

test("outbox残件がある場合は古いログを整理しない", async () => {
  const files = new MemoryFileStore();
  const adapter = new CollaborativeFileStorageAdapter(baseAdapter, files, "d1");
  files.files.set("changes/project_p1/d1_000001.json", JSON.stringify([{ ...operation(1), createdAt: "2026-01-01T00:00:00.000Z" }]));
  assert.equal(await adapter.collectProjectLogs("p1", { hasLocalPendingOutbox: true, now: new Date("2026-07-05T00:00:00.000Z") }), 0);
  assert.equal(files.files.has("changes/project_p1/d1_000001.json"), true);
});

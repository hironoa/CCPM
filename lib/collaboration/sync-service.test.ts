import assert from "node:assert/strict";
import test from "node:test";

import type { CollaborativePersistenceAdapter } from "../storage/collaborative-types.ts";
import type { CollaborationOperation, CollaborationScope, DeviceHead } from "./types.ts";
import { WorkspaceSyncService, type TimerPort } from "./sync-service.ts";

class FakeTimers implements TimerPort {
  intervals: Array<{ callback: () => void; ms: number }> = [];
  setInterval(callback: () => void, ms: number) { this.intervals.push({ callback, ms }); return this.intervals.length; }
  clearInterval() { /* tracked by service stop */ }
}

const operation: CollaborationOperation = {
  operationId: "op-1", scope: { kind: "project", projectId: "p1" }, actorId: "u1",
  deviceId: "d1", deviceSequence: 1, baseRevision: {}, entityType: "task",
  entityId: "t1", action: "update", changes: { name: "new" }, createdAt: "2026-07-05T00:00:00.000Z",
};
const emptyOutbox = {
  enqueue: async () => undefined,
  listPending: async () => [],
  markSent: async () => undefined,
  discardGeneration: async () => 0,
};

const fakeAdapter = (read: () => Promise<CollaborationOperation[]>): CollaborativePersistenceAdapter => ({
  id: "fake", name: "fake", description: "fake", supportsCollaboration: true,
  isReady: () => true, listProjects: async () => [], loadProject: async () => null,
  saveProject: async () => undefined, deleteProject: async () => undefined,
  loadGlobalUsers: async () => [], saveGlobalUsers: async () => undefined,
  listHeads: async (): Promise<DeviceHead[]> => [], readOperations: read,
  appendOperations: async () => ({ deviceId: "d1", deviceSequence: 1, revision: { d1: 1 }, segment: 1, operationCount: 1, updatedAt: operation.createdAt }),
  listSnapshots: async () => [], writeSnapshot: async () => undefined,
});

test("projectは1秒、workspaceは3秒間隔で開始しstopで解除する", () => {
  const timers = new FakeTimers();
  const service = new WorkspaceSyncService(fakeAdapter(async () => []), { onOperations() {}, onStatus() {}, onConflicts() {} }, emptyOutbox, timers);
  service.start("p1");
  assert.deepEqual(timers.intervals.map((item) => item.ms), [1000, 3000]);
  service.stop();
});

test("同じscopeの前回同期が未完了なら次回を重複実行しない", async () => {
  let release!: () => void;
  let reads = 0;
  const adapter = fakeAdapter(() => { reads += 1; return new Promise((resolve) => { release = () => resolve([operation]); }); });
  const received: CollaborationOperation[] = [];
  const service = new WorkspaceSyncService(adapter, { onOperations: (ops) => received.push(...ops), onStatus() {}, onConflicts() {} }, emptyOutbox);
  const first = service.syncNow({ kind: "project", projectId: "p1" });
  const second = service.syncNow({ kind: "project", projectId: "p1" });
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.equal(reads, 1);
  release();
  await Promise.all([first, second]);
  assert.deepEqual(received, [operation]);
});

test("outboxをscope別にflushする", async () => {
  const appended: CollaborationScope[] = [];
  const adapter = fakeAdapter(async () => []);
  adapter.appendOperations = async (scope) => { appended.push(scope); return { deviceId: "d1", deviceSequence: 1, revision: { d1: 1 }, segment: 1, operationCount: 1, updatedAt: operation.createdAt }; };
  const outbox = { enqueue: async () => undefined, listPending: async () => [operation], markSent: async () => undefined, discardGeneration: async () => 0 };
  const service = new WorkspaceSyncService(adapter, { onOperations() {}, onStatus() {}, onConflicts() {} }, outbox);
  await service.flushOutbox(operation.scope);
  assert.deepEqual(appended, [operation.scope]);
});

test("100操作を取り込んだprojectは不変snapshotを作成する", async () => {
  const operations = Array.from({ length: 100 }, (_, index) => ({
    ...operation,
    operationId: `op-${index + 1}`,
    deviceSequence: index + 1,
  }));
  const adapter = fakeAdapter(async () => operations);
  const snapshots: unknown[] = [];
  let prunes = 0;
  let collections = 0;
  const generations: number[] = [];
  adapter.writeSnapshot = async (snapshot) => { snapshots.push(snapshot); };
  adapter.pruneSnapshots = async () => { prunes += 1; return 0; };
  adapter.collectProjectLogs = async (_projectId, input) => {
    assert.equal(input.hasLocalPendingOutbox, false);
    collections += 1;
    return 0;
  };
  const service = new WorkspaceSyncService(
    adapter,
    {
      onOperations() {}, onStatus() {}, onConflicts() {},
      getProjectSnapshotData: () => ({ tasks: [{ id: "t1" }] }),
      onSnapshotGeneration: (_projectId, generation) => generations.push(generation),
    },
    emptyOutbox,
  );
  await service.syncNow({ kind: "project", projectId: "p1" });
  assert.equal(snapshots.length, 1);
  assert.equal(prunes, 1);
  assert.equal(collections, 1);
  assert.deepEqual(generations, [1]);
});

test("focus時はprojectとworkspaceを即時同期する", async () => {
  let reads = 0;
  const service = new WorkspaceSyncService(
    fakeAdapter(async () => { reads += 1; return []; }),
    { onOperations() {}, onStatus() {}, onConflicts() {} },
    emptyOutbox,
  );
  await service.syncOnFocus("p1");
  assert.equal(reads, 2);
});

test("非表示時は10秒未満の定期pollをスキップする", async () => {
  let now = 0;
  let reads = 0;
  const timers = new FakeTimers();
  const service = new WorkspaceSyncService(
    fakeAdapter(async () => { reads += 1; return []; }),
    { onOperations() {}, onStatus() {}, onConflicts() {} },
    emptyOutbox,
    timers,
    { now: () => now, isHidden: () => true },
  );
  service.start("p1");
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.equal(reads, 2);
  now = 1000;
  timers.intervals[0].callback();
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.equal(reads, 2);
  now = 10000;
  timers.intervals[0].callback();
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.equal(reads, 3);
  service.stop();
});

test("古い世代のoutboxは送信せず通知する", async () => {
  const adapter = fakeAdapter(async () => []);
  adapter.getSyncGeneration = async () => 2;
  const appended: string[] = [];
  adapter.appendOperations = async (_scope, operations) => {
    appended.push(...operations.map((item) => item.operationId));
    return { deviceId: "d1", deviceSequence: 2, revision: { d1: 2 }, segment: 1, operationCount: 1, updatedAt: operation.createdAt };
  };
  const stale: string[] = [];
  const pending = [{ ...operation, operationId: "old", generation: 1 }, { ...operation, operationId: "current", generation: 2 }];
  const outbox = {
    enqueue: async () => undefined,
    listPending: async () => pending,
    markSent: async () => undefined,
    discardGeneration: async () => 0,
  };
  const service = new WorkspaceSyncService(adapter, {
    onOperations() {}, onStatus() {}, onConflicts() {},
    onStaleOutbox: (operations) => stale.push(...operations.map((item) => item.operationId)),
  }, outbox);
  await service.flushOutbox({ kind: "project", projectId: "p1" });
  assert.deepEqual(appended, ["current"]);
  assert.deepEqual(stale, ["old"]);
});

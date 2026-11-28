import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { useStore } from "./store.ts";
import { buildProjectPayload } from "./projectPayload.ts";
import { buildBackup, parseBackup, serializeBackup } from "./projectBackup.ts";
import { storageManager } from "./storage/index.ts";
import { LocalStorageAdapter } from "./storage/local-adapter.ts";
import { FileStorageAdapter } from "./storage/file-adapter.ts";
import { CollaborativeFileStorageAdapter, type CollaborationFileStore } from "./storage/collaborative-file-adapter.ts";
import { diffProjectData, applyProjectOperations } from "./collaboration/shared-change.ts";
import { operationOutbox } from "./collaboration/outbox.ts";
import { QUANTITY_FIELDS } from "./quantityProgress.ts";
import type { Task } from "./types.ts";

const initial = useStore.getState();
afterEach(() => useStore.setState(initial));
const task: Task = { id: "a", name: "QAC", duration: 10, type: "regular", status: "in_progress", progress: 40,
  actualDuration: 4, remainingDuration: 6, predecessors: [], quantityTotal: 60, quantityDone: 24, quantityUnit: "項目",
  manualStartDate: new Date(2026, 0, 6), remainingOverridden: true };
const prepare = () => {
  useStore.setState({ ...initial, currentProjectId: "quantity-persist", tasks: [task], isLoading: false,
    projectStartDate: new Date(2026, 0, 5), saveData: async () => {},
    taskStatusLogs: [{ id: "s", taskId: "a", date: "2026-01-06", progress: 40, remainingDuration: 6, quantityDone: 24 }] });
  return buildProjectPayload(useStore.getState());
};
const assertRestored = () => {
  const state = useStore.getState();
  for (const field of QUANTITY_FIELDS) assert.equal(state.tasks[0][field], task[field]);
  assert.equal(state.taskStatusLogs[0].quantityDone, 24);
  assert.equal(state.tasks[0].remainingOverridden, true);
  assert.ok(state.tasks[0].manualStartDate instanceof Date);
  assert.ok(state.projectStartDate instanceof Date);
};
const fileAdapter = async () => {
  const files = new Map<string, string>([["workspace_meta.json", '{"projects":[]}']]);
  const handle = { name: "workspace", queryPermission: async () => "granted", getFileHandle: async (name: string) => ({
    getFile: async () => ({ text: async () => files.get(name) ?? "null" }),
    createWritable: async () => ({ write: async (text: string) => { files.set(name, text); }, close: async () => {} }),
  }) } as unknown as FileSystemDirectoryHandle;
  const adapter = new FileStorageAdapter({ load: async () => handle, save: async () => {}, clear: async () => {} });
  await adapter.restoreConnection(); return adapter;
};
class MemoryFiles implements CollaborationFileStore {
  files = new Map<string, string>();
  async read(path: string) { return this.files.get(path) ?? null; }
  async write(path: string, text: string) { this.files.set(path, text); }
  async list(prefix: string) { return [...this.files.keys()].filter(path => path.startsWith(prefix)); }
  async remove(path: string) { this.files.delete(path); }
}
for (const mode of ["local", "file", "collaborative"] as const) test(`${mode}: payload往復・読込・バックアップ復元・Date・旧データ互換`, async (t) => {
  const values = new Map<string, string>();
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  t.after(() => { if (descriptor) Object.defineProperty(globalThis, "localStorage", descriptor); else Reflect.deleteProperty(globalThis, "localStorage"); });
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
    getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => values.set(key, value), removeItem: (key: string) => values.delete(key),
  } });
  const adapter = mode === "local" ? new LocalStorageAdapter() : mode === "file" ? await fileAdapter()
    : new CollaborativeFileStorageAdapter(await fileAdapter(), new MemoryFiles(), "d1");
  t.mock.method(storageManager, "getAdapter", () => adapter);
  // IndexedDB のキューは別途既存テストの対象。ここではJSONの保存復元を検証する。
  t.mock.method(operationOutbox, "enqueue", async () => {});
  t.mock.method(operationOutbox, "listPending", async () => []);
  t.mock.method(operationOutbox, "markSent", async () => {});
  const payload = prepare();
  await adapter.saveProject("saved", "saved", payload);
  assert.deepEqual(await adapter.loadProject("saved"), JSON.parse(JSON.stringify(payload)));
  await useStore.getState().switchProject("saved");
  assertRestored();
  const backup = parseBackup(serializeBackup(buildBackup({ ...useStore.getState(), project: { id: "saved", name: "saved" } })));
  assert.ok(backup.ok);
  await useStore.getState().restoreBackup(backup.backup);
  assertRestored();
  const oldTask = { ...task };
  for (const field of QUANTITY_FIELDS) delete oldTask[field];
  delete oldTask.remainingOverridden;
  const { quantityDone, ...oldLog } = payload.taskStatusLogs[0];
  assert.equal(quantityDone, 24);
  await adapter.saveProject("old", "old", { ...payload, tasks: [oldTask], taskStatusLogs: [oldLog] });
  await useStore.getState().switchProject("old");
  for (const field of QUANTITY_FIELDS) assert.equal(Object.hasOwn(useStore.getState().tasks[0], field), false);
  assert.equal(Object.hasOwn(useStore.getState().taskStatusLogs[0], "quantityDone"), false);
  assert.equal(Object.hasOwn(useStore.getState().tasks[0], "remainingOverridden"), false);
  assert.ok(useStore.getState().tasks[0].manualStartDate instanceof Date);
});
test("版の復元で件数・状態ログ・Dateを復元する", () => {
  const data = JSON.parse(JSON.stringify(prepare()));
  useStore.setState({ versions: [{ id: "v", timestamp: "2026-01-06T00:00:00Z", author: "test", message: "test", data }] });
  useStore.getState().restoreVersion("v");
  assertRestored();
});
test("件数だけの変更でも版が作られる", async (t) => {
  const adapter = await fileAdapter();
  t.mock.method(storageManager, "getAdapter", () => adapter);
  prepare();
  useStore.setState({ saveData: initial.saveData });
  await useStore.getState().saveData();
  await useStore.getState().saveDataNow();
  const count = useStore.getState().versions.length;
  useStore.getState().updateTask("a", { quantityTotal: 120 });
  await useStore.getState().saveDataNow();
  assert.equal(useStore.getState().versions.length, count + 1);
  assert.equal(useStore.getState().versions.at(-1)?.data.tasks[0].quantityTotal, 120);
});
test("共同ファイルのsnapshotと操作ログは量の付与・変更・削除を他端末へ運ぶ", async () => {
  const adapter = new CollaborativeFileStorageAdapter(await fileAdapter(), new MemoryFiles(), "d1");
  const payload = JSON.parse(JSON.stringify(prepare())) as Record<string, unknown>;
  await adapter.saveProject("p", "p", payload);
  await adapter.writeSnapshot({ projectId: "p", snapshotId: "s", schemaVersion: 1, syncGeneration: 0,
    revision: {}, appliedOperationIds: [], createdAt: "2026-01-06T00:00:00Z", data: payload });
  assert.deepEqual(await adapter.loadProject("p"), payload);
  const plain = { tasks: [{ id: "a" }], taskStatusLogs: [] };
  const marked = { tasks: [{ id: "a", quantityTotal: 60, quantityDone: 24, quantityUnit: "件" }], taskStatusLogs: [{ id: "s", quantityDone: 24 }] };
  const changed = { tasks: [{ id: "a", quantityTotal: 120, quantityDone: 60, quantityUnit: "項目" }], taskStatusLogs: [{ id: "s", quantityDone: 60 }] };
  let sequence = 0;
  let revision = {};
  for (const [before, after] of [[plain, marked], [marked, changed], [changed, plain]]) {
    const operations = diffProjectData({ actorId: "u", deviceId: "d1", projectId: "p", revision, nextSequence: () => ++sequence }, before, after);
    const scope = { kind: "project" as const, projectId: "p" };
    await adapter.appendOperations(scope, operations);
    const transported = await adapter.readOperations(scope, revision);
    const merged = applyProjectOperations(before, transported);
    assert.deepEqual(merged.data.tasks, after.tasks);
    assert.deepEqual(merged.data.taskStatusLogs, after.taskStatusLogs);
    revision = merged.revision;
    if (after === plain) assert.deepEqual(operations[0].changes, { quantityTotal: null, quantityUnit: null, quantityDone: null });
  }
});

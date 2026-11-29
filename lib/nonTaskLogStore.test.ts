import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { endUndoGroup, useStore } from "./store.ts";
import { buildProjectPayload } from "./projectPayload.ts";
import { buildBackup, parseBackup, serializeBackup } from "./projectBackup.ts";
import { storageManager } from "./storage/index.ts";
import { LocalStorageAdapter } from "./storage/local-adapter.ts";
import { FileStorageAdapter } from "./storage/file-adapter.ts";
import { CollaborativeFileStorageAdapter, type CollaborationFileStore } from "./storage/collaborative-file-adapter.ts";
import { applyProjectOperations, diffProjectData } from "./collaboration/shared-change.ts";
import { operationOutbox } from "./collaboration/outbox.ts";
import type { NonTaskLog, Task } from "./types.ts";

const initial = useStore.getState();
const date = "2026-11-20";
const saved: NonTaskLog[] = [{ id: "n", resourceId: "r", date, hours: 3.5 }];
const resource = { id: "r", name: "鈴木", capacity: 8, monthlyHourLimit: 140 };
const task: Task = { id: "t", name: "作業", resourceId: "r", duration: 8, status: "todo", progress: 0, type: "regular", predecessors: [] };
let sequence = 0;
beforeEach(() => useStore.setState({ ...initial, nonTaskLogs: [], tasks: [task], dailyLogs: [], taskStatusLogs: [], resources: [resource],
  isLoading: false, currentProjectId: `hours-${++sequence}`, projectStartDate: new Date(2026, 10, 2), saveData: async () => {} }));
afterEach(() => useStore.setState(initial));
const logs = () => useStore.getState().nonTaskLogs;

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

test("作業以外の時間は人・日ごとに置換し、小数第2位に丸める。無効値は消す", () => {
  const store = useStore.getState();
  const before = { tasks: store.tasks, dailyLogs: store.dailyLogs, taskStatusLogs: store.taskStatusLogs };
  store.setNonTaskHours("r", date, 1.234);
  const id = logs()[0].id;
  assert.equal(logs()[0].hours, 1.23);
  store.setNonTaskHours("r", date, 2.345);
  assert.deepEqual(logs(), [{ id, resourceId: "r", date, hours: 2.35 }]);
  store.setNonTaskHours("other", date, 1);
  store.setNonTaskHours("r", "2026-11-21", 2);
  assert.equal(logs().length, 3);
  for (const value of [null, 0, -1, NaN, Infinity, -Infinity, 0.001]) {
    store.setNonTaskHours("r", date, 3);
    store.setNonTaskHours("r", date, value);
    assert.equal(logs().length, 2);
  }
  const after = useStore.getState();
  assert.deepEqual({ tasks: after.tasks, dailyLogs: after.dailyLogs, taskStatusLogs: after.taskStatusLogs }, before);
});

test("時間と上限はUndoで戻せる。担当者削除で記録を消し、Undoで一緒に戻す", async () => {
  const store = useStore.getState();
  store.setNonTaskHours("r", date, 3.5);
  await Promise.resolve(); endUndoGroup();
  store.updateResource("r", { monthlyHourLimit: undefined });
  await Promise.resolve(); endUndoGroup();
  assert.equal(useStore.getState().resources[0].monthlyHourLimit, undefined);
  store.undo();
  assert.equal(useStore.getState().resources[0].monthlyHourLimit, 140);
  store.undo(); assert.deepEqual(logs(), []);
  store.redo(); assert.equal(logs()[0].hours, 3.5);
  store.deleteResource("r");
  await Promise.resolve(); endUndoGroup();
  assert.deepEqual(logs(), []);
  assert.equal(useStore.getState().tasks[0].resourceId, undefined);
  store.undo(); assert.equal(logs()[0].hours, 3.5);
  assert.equal(useStore.getState().resources[0].id, "r");
});

for (const noWork of [false, true]) for (const mode of ["local", "file", "collaborative-file"] as const) test(`${mode} 作業なし${noWork}: 保存・読み込み・バックアップと旧データ`, async t => {
  const saved: NonTaskLog[] = [{ id: `nontask:r:${date}`, resourceId: "r", date, hours: noWork ? 0 : 3.5, ...(noWork ? { noWork: true } : {}) }];
  const values = new Map<string, string>();
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  t.after(() => { if (descriptor) Object.defineProperty(globalThis, "localStorage", descriptor); else Reflect.deleteProperty(globalThis, "localStorage"); });
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
    getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => values.set(key, value), removeItem: (key: string) => values.delete(key),
  } });
  const adapter = mode === "local" ? new LocalStorageAdapter() : mode === "file" ? await fileAdapter()
    : new CollaborativeFileStorageAdapter(await fileAdapter(), new MemoryFiles(), "d1");
  t.mock.method(storageManager, "getAdapter", () => adapter);
  t.mock.method(operationOutbox, "enqueue", async () => {});
  t.mock.method(operationOutbox, "listPending", async () => []);
  t.mock.method(operationOutbox, "markSent", async () => {});
  useStore.setState({ nonTaskLogs: saved });
  const payload = buildProjectPayload(useStore.getState());
  await adapter.saveProject("saved", "saved", payload);
  assert.deepEqual(await adapter.loadProject("saved"), JSON.parse(JSON.stringify(payload)));
  const restored = () => {
    assert.deepEqual(logs(), saved);
    assert.equal(useStore.getState().resources[0].monthlyHourLimit, 140);
  };
  useStore.setState({ nonTaskLogs: [], resources: [] });
  await useStore.getState().switchProject("saved"); restored();
  const backup = parseBackup(serializeBackup(buildBackup({ ...useStore.getState(), project: { id: "saved", name: "saved" } })));
  assert.ok(backup.ok);
  useStore.setState({ nonTaskLogs: [], resources: [] });
  await useStore.getState().restoreBackup(backup.backup); restored();
  const { nonTaskLogs: omitted, ...old } = payload;
  assert.equal(omitted.length, 1);
  await adapter.saveProject("old", "old", { ...old, resources: [{ id: "r", name: "鈴木", capacity: 8 }] });
  await useStore.getState().switchProject("old");
  assert.deepEqual(logs(), []);
  assert.equal(useStore.getState().resources[0].monthlyHourLimit, undefined);
});

test("版の復元では記録と上限を戻し、古い版では消す", () => {
  useStore.setState({ nonTaskLogs: saved });
  const data = JSON.parse(JSON.stringify(buildProjectPayload(useStore.getState())));
  const { nonTaskLogs: omitted, ...old } = data;
  assert.equal(omitted.length, 1);
  useStore.setState({ nonTaskLogs: [], resources: [], versions: [
    { id: "v", timestamp: "2026-11-20T00:00:00Z", author: "test", message: "test", data },
    { id: "old", timestamp: "2026-11-19T00:00:00Z", author: "test", message: "test", data: { ...old, resources: [{ id: "r", name: "鈴木", capacity: 8 }] } },
  ] });
  useStore.getState().restoreVersion("v"); assert.deepEqual(logs(), saved);
  assert.equal(useStore.getState().resources[0].monthlyHourLimit, 140);
  useStore.getState().restoreVersion("old"); assert.deepEqual(logs(), []);
  assert.equal(useStore.getState().resources[0].monthlyHourLimit, undefined);
});

test("共同編集で時間の追加・置換・削除と上限の設定・削除が運ばれる", () => {
  const base = { tasks: [], resources: [{ id: "r", name: "鈴木", capacity: 8 }], nonTaskLogs: [] as NonTaskLog[] };
  const added = { ...base, resources: [resource], nonTaskLogs: saved };
  const changed = { ...added, nonTaskLogs: [{ ...saved[0], hours: 4 }] };
  let remote: Record<string, unknown> = structuredClone(base);
  let deviceSequence = 0;
  for (const [before, after] of [[base, added], [added, changed], [changed, base]]) {
    const operations = diffProjectData({ actorId: "u", deviceId: "d1", projectId: "p", revision: {}, nextSequence: () => ++deviceSequence }, before, after);
    assert.ok(operations.some(operation => operation.entityType === "nonTaskLog"));
    if (after === base) assert.deepEqual(operations.find(operation => operation.entityType === "resource")?.changes, { monthlyHourLimit: null });
    remote = applyProjectOperations(remote, JSON.parse(JSON.stringify(operations))).data as Record<string, unknown>;
    assert.deepEqual(remote.resources, after.resources);
    assert.deepEqual(remote.nonTaskLogs, after.nonTaskLogs);
  }
});

test("取り込みreplaceで作業以外の時間も消す", async () => {
  useStore.setState({ nonTaskLogs: saved });
  await useStore.getState().importTaskRows([{ no: "1", name: "新しい作業", duration: 8, actualDuration: 0, parentInferred: false,
    predecessorNos: [], predecessorLabels: [], resourceName: "" }], "replace");
  assert.deepEqual(logs(), []);
});

test("共同編集の取り込みで記録と上限を更新・削除できる", () => {
  const projectId = useStore.getState().currentProjectId!;
  const base = buildProjectPayload(useStore.getState());
  const added = { ...base, nonTaskLogs: saved, resources: [{ ...resource, monthlyHourLimit: 120 }] };
  const cleared = { ...added, nonTaskLogs: [], resources: [{ id: "r", name: "鈴木", capacity: 8 }] };
  let deviceSequence = 0;
  for (const [before, after] of [[base, added], [added, cleared]]) {
    const operations = diffProjectData({ actorId: "u", deviceId: "remote", projectId, revision: {}, nextSequence: () => ++deviceSequence }, before, after);
    useStore.getState().applyRemoteOperations(JSON.parse(JSON.stringify(operations)));
    assert.deepEqual(logs(), after.nonTaskLogs);
    assert.deepEqual(useStore.getState().resources, after.resources);
  }
});

test("作業以外の時間だけ、対策だけを変えた保存でも版が作られる", async (t) => {
  const adapter = await fileAdapter();
  t.mock.method(storageManager, "getAdapter", () => adapter);
  useStore.setState({ saveData: initial.saveData });
  await useStore.getState().saveData();
  await useStore.getState().saveDataNow();
  const count = useStore.getState().versions.length;
  useStore.getState().setNonTaskHours("r", date, 3.5);
  await useStore.getState().saveDataNow();
  assert.equal(useStore.getState().versions.length, count + 1);
  assert.deepEqual(useStore.getState().versions.at(-1)?.data.nonTaskLogs, [{ id: `nontask:r:${date}`, resourceId: "r", date, hours: 3.5 }]);
  useStore.getState().addCountermeasure({ action: "予約を前倒しする", owner: "佐藤", createdDate: date });
  await useStore.getState().saveDataNow();
  assert.equal(useStore.getState().versions.length, count + 2);
  // 何も変えていない保存では、版を増やさない。
  await useStore.getState().saveDataNow();
  assert.equal(useStore.getState().versions.length, count + 2);
});

test("作業なしの設定・解除は本人の当日だけを置換し、時間の記録は解除で消さない", t => {
  const store = useStore.getState();
  const save = t.mock.method(store, "saveData", async () => {});
  store.setNonTaskHours("other", date, 2);
  store.setNonTaskHours("r", "2026-11-19", 3);
  store.setNonTaskHours("r", date, 4);
  const before = logs().slice(0, 2);
  store.setNoWorkDay("r", date, true);
  assert.deepEqual(logs(), [...before, { id: `nontask:r:${date}`, resourceId: "r", date, hours: 0, noWork: true }]);
  store.setNoWorkDay("r", date, true);
  assert.equal(logs().length, 3);
  store.setNoWorkDay("r", date, false);
  assert.deepEqual(logs(), before);
  store.setNonTaskHours("r", date, 4);
  store.setNoWorkDay("r", date, false);
  assert.equal(logs().at(-1)?.hours, 4);
  assert.equal(save.mock.callCount(), 8);
});
test("作業なしの日に時間を入れるとnoWorkが消え、空欄・0なら記録が消える", () => {
  const store = useStore.getState();
  for (const hours of [2, null, 0]) {
    store.setNoWorkDay("r", date, true);
    store.setNonTaskHours("r", date, hours);
    assert.deepEqual(logs(), hours ? [{ id: `nontask:r:${date}`, resourceId: "r", date, hours }] : []);
  }
});
test("作業なしの設定・解除をUndo/Redoできる", async () => {
  const store = useStore.getState();
  store.setNoWorkDay("r", date, true);
  await Promise.resolve(); endUndoGroup();
  store.undo(); assert.deepEqual(logs(), []);
  store.redo(); assert.equal(logs()[0].noWork, true);
  store.setNoWorkDay("r", date, false);
  await Promise.resolve(); endUndoGroup();
  store.undo(); assert.equal(logs()[0].noWork, true);
});
test("共同編集で作業なし→時間入力→作業なし→解除をJSON経由で反映する", () => {
  const store = useStore.getState();
  let before = buildProjectPayload(store);
  let remote: Record<string, unknown> = structuredClone(before);
  let sequence = 0;
  for (const change of [() => store.setNoWorkDay("r", date, true), () => store.setNonTaskHours("r", date, 2),
    () => store.setNoWorkDay("r", date, true), () => store.setNoWorkDay("r", date, false)]) {
    change();
    const after = buildProjectPayload(useStore.getState());
    const operations = diffProjectData({ actorId: "u", deviceId: "remote", projectId: store.currentProjectId!, revision: {}, nextSequence: () => ++sequence }, before, after);
    remote = applyProjectOperations(remote, JSON.parse(JSON.stringify(operations))).data as Record<string, unknown>;
    assert.deepEqual(remote.nonTaskLogs, after.nonTaskLogs);
    before = after;
  }
});

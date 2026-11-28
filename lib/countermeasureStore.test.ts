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
import { buildDailyReport } from "./dailyReport.ts";
import type { Countermeasure, Task, TaskStatusLog } from "./types.ts";

const initial = useStore.getState();
const date = "2026-11-30";
let sequence = 0;
const task = (): Task => ({ id: "a", name: "割り込み処理の確認", type: "regular", predecessors: [], resourceId: "r",
  duration: 16, actualDuration: 4, remainingDuration: 20, progress: 17, status: "in_progress" });
const statusLog = (): TaskStatusLog => ({ id: "s", taskId: "a", date, progress: 17, remainingDuration: 20 });
beforeEach(() => {
  useStore.setState({ ...initial, tasks: [task()], taskStatusLogs: [statusLog()], dailyLogs: [], countermeasures: [],
    resources: [{ id: "r", name: "鈴木", capacity: 8 }], isLoading: false, currentProjectId: `countermeasure-${++sequence}`,
    projectStartDate: new Date(2026, 10, 24), saveData: async () => {} });
});
afterEach(() => useStore.setState(initial));
const measures = () => useStore.getState().countermeasures;

test("対策を足す。前後の空白を落とし、空の項目は持たない。何をするかが空なら足さない", () => {
  const store = useStore.getState();
  store.addCountermeasure({ taskId: "a", action: " 回路担当に同席を頼む ", owner: " 佐藤 ", dueDate: "2026-12-02", createdDate: date });
  store.addCountermeasure({ action: "上に相談する", owner: "", createdDate: date, escalated: false });
  store.addCountermeasure({ action: "   ", owner: "佐藤", createdDate: date });
  assert.equal(measures().length, 2);
  const [first, second] = measures();
  assert.deepEqual({ ...first, id: "" }, { id: "", taskId: "a", action: "回路担当に同席を頼む", owner: "佐藤", dueDate: "2026-12-02", createdDate: date });
  assert.deepEqual(Object.keys(second).sort(), ["action", "createdDate", "id", "owner"]);
  assert.notEqual(first.id, second.id);
});

test("済んだ日を入れる・戻す・対策を消す", () => {
  const store = useStore.getState();
  store.addCountermeasure({ action: "人を足す", owner: "佐藤", createdDate: date });
  const id = measures()[0].id;
  store.setCountermeasureDone(id, "2026-12-01");
  assert.equal(measures()[0].doneDate, "2026-12-01");
  store.setCountermeasureDone(id, null);
  assert.equal(Object.hasOwn(measures()[0], "doneDate"), false);
  store.deleteCountermeasure(id);
  assert.deepEqual(measures(), []);
});

test("対策の追加と済みは、それぞれ1手で元に戻せる", async () => {
  const store = useStore.getState();
  store.addCountermeasure({ action: "順番を入れ替える", owner: "佐藤", createdDate: date, escalated: true });
  await Promise.resolve(); endUndoGroup();
  store.setCountermeasureDone(measures()[0].id, "2026-12-01");
  await Promise.resolve(); endUndoGroup();
  useStore.getState().undo();
  assert.equal(Object.hasOwn(measures()[0], "doneDate"), false);
  useStore.getState().undo();
  assert.deepEqual(measures(), []);
  useStore.getState().redo();
  assert.equal(measures()[0].action, "順番を入れ替える");
  assert.equal(measures()[0].escalated, true);
});

test("残りが増えた理由は、その日の記録にだけ残す。残り時間・進捗・状態は変えない", () => {
  const before = structuredClone(useStore.getState().tasks);
  useStore.getState().setRemainingIncreaseReason("a", date, " 待ちが発生した ");
  assert.deepEqual(useStore.getState().taskStatusLogs, [{ ...statusLog(), remainingIncreaseReason: "待ちが発生した" }]);
  assert.deepEqual(useStore.getState().tasks.map(({ status, progress, remainingDuration, actualDuration }) => ({ status, progress, remainingDuration, actualDuration })),
    before.map(({ status, progress, remainingDuration, actualDuration }) => ({ status, progress, remainingDuration, actualDuration })));
  // その日の記録が無ければ何もしない。null で消す。
  useStore.getState().setRemainingIncreaseReason("a", "2026-12-01", "割り込みが入った");
  assert.equal(useStore.getState().taskStatusLogs.length, 1);
  useStore.getState().setRemainingIncreaseReason("a", date, null);
  assert.deepEqual(useStore.getState().taskStatusLogs, [statusLog()]);
});

test("残りを入れ直しても、その日に選んだ理由は残る", () => {
  useStore.getState().setRemainingIncreaseReason("a", date, "見積もりが甘かった");
  useStore.getState().updateTask("a", { remainingDuration: 24, asOfDate: date });
  const log = useStore.getState().taskStatusLogs.find(item => item.date === date);
  assert.equal(log?.remainingDuration, 24);
  assert.equal(log?.remainingIncreaseReason, "見積もりが甘かった");
});

test("日報の困りごとに、残りが増えた理由が入る", () => {
  useStore.getState().setRemainingIncreaseReason("a", date, "割り込みが入った");
  const state = useStore.getState();
  const report = buildDailyReport({ ...state, date, resourceId: "r", resourceName: "鈴木" });
  assert.ok(report.includes("・割り込み処理の確認（残りが増えた）：割り込みが入った"));
});

test("理由を選んだあとで残りを前の日以下に直したら、日報に「残りが増えた」を出さない", () => {
  useStore.getState().setRemainingIncreaseReason("a", date, "割り込みが入った");
  const task = useStore.getState().tasks.find(item => item.id === "a")!;
  useStore.getState().updateTask("a", { remainingDuration: task.duration / 2, asOfDate: date });
  const state = useStore.getState();
  const report = buildDailyReport({ ...state, date, resourceId: "r", resourceName: "鈴木" });
  assert.ok(!report.includes("残りが増えた"), report);
});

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
const saved: Countermeasure[] = [
  { id: "m1", taskId: "a", action: "回路担当に同席を頼む", owner: "佐藤", dueDate: "2026-12-02", createdDate: date, escalated: true },
  { id: "m2", action: "上に相談する", owner: "", createdDate: date, doneDate: "2026-12-01" },
];

for (const mode of ["local", "file", "collaborative"] as const) test(`${mode}: 対策と理由が、保存・読込・バックアップ復元で往復する。旧データも読める`, async t => {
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
  useStore.setState({ countermeasures: saved, taskStatusLogs: [{ ...statusLog(), remainingIncreaseReason: "待ちが発生した" }] });
  const payload = buildProjectPayload(useStore.getState());
  await adapter.saveProject("saved", "saved", payload);
  assert.deepEqual(await adapter.loadProject("saved"), JSON.parse(JSON.stringify(payload)));
  const assertRestored = () => {
    assert.deepEqual(measures(), saved);
    assert.equal(useStore.getState().taskStatusLogs[0].remainingIncreaseReason, "待ちが発生した");
  };
  useStore.setState({ countermeasures: [], taskStatusLogs: [] });
  await useStore.getState().switchProject("saved");
  assertRestored();
  const backup = parseBackup(serializeBackup(buildBackup({ ...useStore.getState(), project: { id: "saved", name: "saved" } })));
  assert.ok(backup.ok);
  useStore.setState({ countermeasures: [] });
  await useStore.getState().restoreBackup(backup.backup);
  assertRestored();
  // 相談フラグのない既存の対策も、そのまま読み込める。
  const legacy = saved.map(({ escalated: omittedEscalated, ...item }) => {
    assert.ok(omittedEscalated === undefined || omittedEscalated === true);
    return item;
  });
  await adapter.saveProject("legacy", "legacy", { ...payload, countermeasures: legacy });
  await useStore.getState().switchProject("legacy");
  assert.deepEqual(measures(), legacy);
  assert.ok(measures().every(item => !Object.hasOwn(item, "escalated")));
  // この機能より前に保存されたデータには、対策の項目そのものが無い。
  const { countermeasures: omitted, ...old } = payload;
  assert.equal(omitted.length, 2);
  await adapter.saveProject("old", "old", { ...old, taskStatusLogs: [statusLog()] });
  await useStore.getState().switchProject("old");
  assert.deepEqual(measures(), []);
  assert.equal(Object.hasOwn(useStore.getState().taskStatusLogs[0], "remainingIncreaseReason"), false);
});

test("版の復元で対策を復元する。対策の無い古い版では空になる", () => {
  useStore.setState({ countermeasures: saved });
  const data = JSON.parse(JSON.stringify(buildProjectPayload(useStore.getState())));
  const { countermeasures: omitted, ...old } = data;
  assert.equal(omitted.length, 2);
  useStore.setState({ countermeasures: [], versions: [
    { id: "v", timestamp: "2026-11-30T00:00:00Z", author: "test", message: "test", data },
    { id: "old", timestamp: "2026-11-29T00:00:00Z", author: "test", message: "test", data: old },
  ] });
  useStore.getState().restoreVersion("v");
  assert.deepEqual(measures(), saved);
  useStore.getState().restoreVersion("old");
  assert.deepEqual(measures(), []);
});

test("共同編集: 対策の追加・済み・済みの取り消し・削除と、理由の付け外しを項目ごとの操作で運ぶ", () => {
  const base = { tasks: [], taskStatusLogs: [{ id: "s", taskId: "a", date, progress: 17, remainingDuration: 20 }], countermeasures: [] as Record<string, unknown>[] };
  const added = { ...base, countermeasures: [{ id: "m1", taskId: "a", action: "人を足す", owner: "佐藤", dueDate: "2026-12-02", createdDate: date, escalated: true }],
    taskStatusLogs: [{ ...base.taskStatusLogs[0], remainingIncreaseReason: "待ちが発生した" }] };
  const finished = { ...added, countermeasures: [{ ...added.countermeasures[0], doneDate: "2026-12-01" }] };
  const reopened = { ...added, countermeasures: [{ id: "m1", taskId: "a", action: "人を足す", owner: "佐藤", createdDate: date }], taskStatusLogs: base.taskStatusLogs };
  let deviceSequence = 0;
  let remote: Record<string, unknown> = JSON.parse(JSON.stringify(base));
  const expectedTypes = [["countermeasure", "taskStatusLog"], ["countermeasure"], ["countermeasure", "taskStatusLog"], ["countermeasure"]];
  const steps = [[base, added], [added, finished], [finished, reopened], [reopened, base]] as const;
  steps.forEach(([before, after], index) => {
    const operations = diffProjectData({ actorId: "u", deviceId: "d1", projectId: "p", revision: {}, nextSequence: () => ++deviceSequence }, before, after);
    assert.deepEqual(operations.map(operation => operation.entityType).sort(), expectedTypes[index]);
    remote = applyProjectOperations(remote, operations).data as Record<string, unknown>;
    assert.deepEqual(remote.countermeasures, after.countermeasures);
    assert.deepEqual(remote.taskStatusLogs, after.taskStatusLogs);
  });
  // 済みの取り消しと期限・理由の削除は null で運び、受け取った側では項目ごと消える。
  const cleared = diffProjectData({ actorId: "u", deviceId: "d1", projectId: "p", revision: {}, nextSequence: () => ++deviceSequence }, finished, reopened);
  assert.deepEqual(cleared.find(operation => operation.entityType === "countermeasure")?.changes, { dueDate: null, doneDate: null, escalated: null });
  assert.deepEqual(cleared.find(operation => operation.entityType === "taskStatusLog")?.changes, { remainingIncreaseReason: null });
});

test("取り込みで既存データを全て上書きすると、対策も消える", async () => {
  useStore.setState({ countermeasures: saved });
  await useStore.getState().importTaskRows([{ no: "1", name: "新しい作業", duration: 8, actualDuration: 0, parentInferred: false,
    predecessorNos: [], predecessorLabels: [], resourceName: "" }], "replace");
  assert.deepEqual(measures(), []);
});

import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { endUndoGroup, useStore } from "./store.ts";
import { buildProjectPayload } from "./projectPayload.ts";
import { parseTaskImportTsv } from "./taskImport.ts";
import { getEstimateStatus } from "./estimateStatus.ts";
import { storageManager } from "./storage/index.ts";
import { LocalStorageAdapter } from "./storage/local-adapter.ts";
import { buildBackup, parseBackup, serializeBackup } from "./projectBackup.ts";
import type { Task } from "./types.ts";

const initial = useStore.getState();
let sequence = 0;
const task = (updates: Partial<Task> = {}): Task => ({ id: "a", name: "a", duration: 8,
  status: "on_hold", progress: 25, actualDuration: 2, remainingDuration: 6,
  type: "regular", predecessors: [], ...updates });
beforeEach(() => {
  useStore.setState({ ...initial, currentProjectId: `estimate-${++sequence}`, tasks: [task()],
    isLoading: false, saveData: async () => {}, projectStartDate: new Date(2026, 0, 5) });
});
afterEach(() => useStore.setState(initial));

test("WBSの追加指定を保存し、他画面の追加には印を付けない", () => {
  useStore.getState().addTask({ name: "WBS", duration: 8, isUnestimated: true });
  assert.equal(useStore.getState().tasks.at(-1)?.isUnestimated, true);
  useStore.getState().addTask({ name: "Gantt", duration: 1 });
  assert.equal(Object.hasOwn(useStore.getState().tasks.at(-1)!, "isUnestimated"), false);
});
test("子の追加で親自身の印が取り除かれる", () => {
  useStore.setState({ tasks: [task({ isUnestimated: true })] });
  useStore.getState().addTask({ name: "child", duration: 8, parentId: "a", isUnestimated: true });
  assert.equal(Object.hasOwn(useStore.getState().tasks[0], "isUnestimated"), false);
  assert.equal(getEstimateStatus(useStore.getState().tasks).unestimatedCount, 1);
});
test("見積の確定で印を項目ごと削除し既存の残工数連動を保つ", () => {
  useStore.setState({ tasks: [task({ isUnestimated: true })] });
  useStore.getState().updateTask("a", { duration: 10 });
  const result = useStore.getState().tasks[0];
  assert.equal(Object.hasOwn(result, "isUnestimated"), false);
  assert.equal(result.remainingDuration, 8);
  assert.equal(result.progress, 20);
});
test("同じ数値の貼り付け確定は印のみを消し残工数・進捗・状態を維持する", async () => {
  const before = task({ isUnestimated: true, remainingDuration: 3, progress: 40 });
  useStore.setState({ tasks: [before] });
  await useStore.getState().applyWbsUpdates([{ taskId: "a", updates: { duration: 8, isUnestimated: undefined } }]);
  const { isUnestimated: omitted, ...expected } = before;
  assert.equal(omitted, true);
  assert.deepEqual(useStore.getState().tasks[0], expected);
});
test("印だけの付与・削除は工数も状態も変更せずUndo/Redoできる", async () => {
  const before = task({ remainingDuration: undefined });
  useStore.setState({ tasks: [before], currentProjectId: `flag-undo-${sequence}` });
  useStore.getState().updateTask("a", { isUnestimated: true });
  await Promise.resolve(); endUndoGroup();
  assert.deepEqual(useStore.getState().tasks[0], { ...before, isUnestimated: true });
  useStore.getState().undo();
  assert.deepEqual(useStore.getState().tasks[0], before);
  useStore.getState().redo();
  useStore.getState().updateTask("a", { isUnestimated: undefined });
  await Promise.resolve(); endUndoGroup();
  assert.deepEqual(useStore.getState().tasks[0], before);
  useStore.getState().undo();
  assert.equal(useStore.getState().tasks[0].isUnestimated, true);
});
test("貼り付け新規行の印を保持し、時間確定はfalseを保存しない", async () => {
  await useStore.getState().applyWbsUpdates([{ updates: { name: "paste", duration: 8, isUnestimated: true } }]);
  const added = useStore.getState().tasks.at(-1)!;
  assert.equal(added.isUnestimated, true);
  assert.equal(buildProjectPayload(useStore.getState()).tasks.at(-1)?.isUnestimated, true);
  useStore.getState().updateTask(added.id, { isUnestimated: undefined });
  const payload = JSON.parse(JSON.stringify(buildProjectPayload(useStore.getState())));
  assert.equal(Object.hasOwn(payload.tasks.at(-1), "isUnestimated"), false);
});
test("取り込みのdurationIssues行だけ印が付き、親自身には付かない", async () => {
  const parsed = parseTaskImportTsv("No\tタスク名\t見積\n1\t親\t\n1.1\t空欄\t\n1.2\t不明\t未定\n1.3\t確定\t8");
  assert.deepEqual(parsed.durationIssues.map((issue) => issue.rowIndex), [0, 1, 2]);
  await useStore.getState().importTaskRows(parsed.rows, "replace", parsed.durationIssues);
  assert.deepEqual(useStore.getState().tasks.map((item) => item.isUnestimated), [undefined, true, true, undefined]);
});
test("local保存・読込・バックアップ復元で印とDateを維持し、旧データは未見積0件", async (t) => {
  const values = new Map<string, string>();
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  t.after(() => { if (descriptor) Object.defineProperty(globalThis, "localStorage", descriptor); else Reflect.deleteProperty(globalThis, "localStorage"); });
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value), removeItem: (key: string) => values.delete(key) } });
  const adapter = new LocalStorageAdapter();
  t.mock.method(storageManager, "getAdapter", () => adapter);
  useStore.setState({ tasks: [task({ isUnestimated: true, manualStartDate: new Date(2026, 0, 6) })] });
  const payload = buildProjectPayload(useStore.getState());
  await adapter.saveProject("saved", "saved", payload);
  await useStore.getState().switchProject("saved");
  assert.equal(useStore.getState().tasks[0].isUnestimated, true);
  assert.ok(useStore.getState().tasks[0].manualStartDate instanceof Date);
  const backup = buildBackup({ ...useStore.getState(), project: { id: "saved", name: "saved" } });
  const parsed = parseBackup(serializeBackup(backup));
  assert.ok(parsed.ok);
  await useStore.getState().restoreBackup(parsed.backup);
  assert.equal(useStore.getState().tasks[0].isUnestimated, true);
  assert.ok(useStore.getState().tasks[0].manualStartDate instanceof Date);
  await adapter.saveProject("old", "old", { ...payload, tasks: [task()] });
  await useStore.getState().switchProject("old");
  assert.equal(getEstimateStatus(useStore.getState().tasks).unestimatedCount, 0);
  assert.equal(Object.hasOwn(useStore.getState().tasks[0], "isUnestimated"), false);
});

test("版の復元は印とDateを保持する", () => {
  const data = JSON.parse(JSON.stringify({ ...buildProjectPayload(useStore.getState()),
    tasks: [task({ isUnestimated: true, manualStartDate: new Date(2026, 0, 6) })] }));
  useStore.setState({ versions: [{ id: "v1", timestamp: "2026-01-05T00:00:00.000Z", author: "test", message: "test", data }] });
  useStore.getState().restoreVersion("v1");
  assert.equal(useStore.getState().tasks[0].isUnestimated, true);
  assert.ok(useStore.getState().tasks[0].manualStartDate instanceof Date);
});

test("同じ値で印も無い貼り付けは更新・保存しない", async (t) => {
  const update = t.mock.method(useStore.getState(), "updateTask");
  const save = t.mock.method(useStore.getState(), "saveData");
  await useStore.getState().applyWbsUpdates([{ taskId: "a", updates: { duration: 8, isUnestimated: undefined } }]);
  assert.equal(update.mock.callCount(), 0);
  assert.equal(save.mock.callCount(), 0);
});

import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { useStore } from "./store.ts";
import { storageManager } from "./storage/index.ts";
import { createUpdateOperation } from "./collaboration/operation-factory.ts";
import type { Task, TaskStatusLog } from "./types.ts";

const initial = useStore.getState();
const today = "2026-11-30";
let sequence = 0;
const base = (id: string, overrides: Partial<Task>): Task => ({ id, name: id, type: "regular", predecessors: [], resourceId: "r",
  duration: 16, actualDuration: 0, remainingDuration: 16, progress: 0, status: "todo", quantityTotal: 60, ...overrides });
const log = (taskId: string, overrides: Partial<TaskStatusLog>): TaskStatusLog => ({ id: `log-${taskId}`, taskId, date: today,
  progress: 0, remainingDuration: 16, ...overrides });

// 保存された値。数値から導き直すと変わってしまう、明示的な操作の結果を並べる。
const savedTasks = (): Task[] => [
  base("started", { status: "in_progress", progress: 10 }),
  base("held", { status: "on_hold", actualDuration: 4, quantityDone: 30, remainingDuration: 4, progress: 50 }),
  base("manual", { status: "in_progress", actualDuration: 4, quantityDone: 30, remainingDuration: 10, progress: 29, remainingOverridden: true }),
  base("reached", { status: "in_progress", actualDuration: 4, quantityDone: 60, remainingDuration: 0.01, progress: 99 }),
  base("finished", { status: "done", actualDuration: 4, quantityDone: 24, remainingDuration: 0, progress: 100 }),
];
const savedLogs = (): TaskStatusLog[] => [
  log("started", { progress: 10 }),
  log("held", { quantityDone: 30, progress: 50, remainingDuration: 4 }),
  log("manual", { quantityDone: 30, progress: 29, remainingDuration: 10 }),
  log("reached", { quantityDone: 60, progress: 99, remainingDuration: 0.01 }),
  log("finished", { quantityDone: 24, progress: 100, remainingDuration: 0 }),
];
const metrics = () => useStore.getState().tasks.map(task => ({ id: task.id, status: task.status, progress: task.progress,
  remainingDuration: task.remainingDuration, actualDuration: task.actualDuration, quantityDone: task.quantityDone,
  remainingOverridden: task.remainingOverridden }));
const savedMetrics = () => savedTasks().map(task => ({ id: task.id, status: task.status, progress: task.progress,
  remainingDuration: task.remainingDuration, actualDuration: task.actualDuration, quantityDone: task.quantityDone,
  remainingOverridden: task.remainingOverridden }));

beforeEach(() => {
  useStore.setState({ ...initial, tasks: [], taskStatusLogs: [], dailyLogs: [], isLoading: false,
    currentProjectId: `quantity-restore-${++sequence}`, projectStartDate: new Date(2026, 10, 28), saveData: async () => {} });
});
afterEach(() => useStore.setState(initial));

test("読み込みは保存された状態・進捗・残り・状態ログをそのまま再生し、繰り返しても変わらない", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date(2026, 11, 2, 12) });
  const adapter = storageManager.getAdapter();
  t.mock.method(adapter, "loadProject", async () => ({ tasks: savedTasks(), taskStatusLogs: savedLogs() }));
  t.mock.method(adapter, "listProjects", async () => [{ id: "saved", name: "saved" }]);
  useStore.setState({ saveDataNow: async () => {}, loadUserPreferences: () => {} });
  for (let round = 0; round < 2; round++) {
    await useStore.getState().switchProject("saved");
    assert.deepEqual(metrics(), savedMetrics());
    assert.deepEqual(useStore.getState().taskStatusLogs, savedLogs());
  }
});

test("版の復元は保存された状態・進捗・残り・状態ログをそのまま再生する", t => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date(2026, 11, 2, 12) });
  useStore.setState({ versions: [{ id: "v", timestamp: "2026-11-30T00:00:00Z", author: "test", message: "test",
    data: { tasks: savedTasks(), taskStatusLogs: savedLogs() } }] });
  useStore.getState().restoreVersion("v");
  assert.deepEqual(metrics(), savedMetrics());
  assert.deepEqual(useStore.getState().taskStatusLogs, savedLogs());
});

test("共同編集の取り込みは、対象外の項目と状態ログを導き直さない", t => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date(2026, 11, 2, 12) });
  useStore.setState({ tasks: savedTasks(), taskStatusLogs: savedLogs() });
  const context = { actorId: "other", deviceId: "other", deviceSequence: 1, revision: {},
    scope: { kind: "project" as const, projectId: useStore.getState().currentProjectId! } };
  useStore.getState().applyRemoteOperations([createUpdateOperation(context, "task", "started", { name: "started" }, { name: "改名" })]);
  assert.equal(useStore.getState().tasks[0].name, "改名");
  assert.deepEqual(metrics(), savedMetrics());
  assert.deepEqual(useStore.getState().taskStatusLogs, savedLogs());
});

for (const setting of ["quantityTotal", "duration"] as const) test(`始めただけの作業は${setting}を変えても進行中のまま`, t => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date(2026, 10, 30, 12) });
  useStore.setState({ tasks: [base("a", {})], taskStatusLogs: [] });
  useStore.getState().updateTask("a", { status: "in_progress", asOfDate: today });
  assert.equal(useStore.getState().tasks[0].status, "in_progress");
  useStore.getState().updateTask("a", setting === "quantityTotal" ? { quantityTotal: 120 } : { duration: 8 });
  assert.equal(useStore.getState().tasks[0].status, "in_progress");
});

test("未着手の作業は件数の報告で進行中になり、完了を解くと進捗0でも進行中になる", () => {
  useStore.setState({ tasks: [base("a", {})], taskStatusLogs: [] });
  useStore.getState().updateTask("a", { quantityDone: 10, asOfDate: today });
  assert.equal(useStore.getState().tasks[0].status, "in_progress");
  useStore.setState({ tasks: [base("a", {})], taskStatusLogs: [] });
  useStore.getState().updateTask("a", { status: "done", asOfDate: today });
  assert.equal(useStore.getState().tasks[0].status, "done");
  useStore.getState().updateTask("a", { status: "in_progress", asOfDate: today });
  assert.equal(useStore.getState().tasks[0].status, "in_progress");
});

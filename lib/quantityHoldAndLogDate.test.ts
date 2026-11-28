import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { endUndoGroup, useStore } from "./store.ts";
import { quantityDoneForDate, quantityPace } from "./quantityProgress.ts";
import { buildDailyReport } from "./dailyReport.ts";
import { storageManager } from "./storage/index.ts";
import { createUpdateOperation } from "./collaboration/operation-factory.ts";
import type { Task, TaskStatusLog } from "./types.ts";

const initial = useStore.getState();
const today = "2026-11-30";
const yesterday = "2026-11-29";
let sequence = 0;
const task = (): Task => ({ id: "a", name: "QAC", type: "regular", predecessors: [], resourceId: "r",
  duration: 16, actualDuration: 4, remainingDuration: 4, progress: 50, status: "in_progress",
  quantityTotal: 60, quantityDone: 30 });
const previousLog = (): TaskStatusLog => ({ id: "y", taskId: "a", date: yesterday,
  quantityDone: 30, progress: 50, remainingDuration: 4 });
beforeEach(() => {
  useStore.setState({ ...initial, tasks: [task()], taskStatusLogs: [previousLog()], dailyLogs: [],
    isLoading: false, currentProjectId: `quantity-hold-date-${++sequence}`,
    projectStartDate: new Date(2026, 10, 28), saveData: async () => {} });
});
afterEach(() => useStore.setState(initial));

for (const done of [199, 200]) test(`保留中の${done}/200件は丸め・全体到達で保留を解除しない`, () => {
  useStore.setState({ tasks: [{ ...task(), quantityTotal: 200, status: "on_hold" }] });
  useStore.getState().updateTask("a", { quantityDone: done, asOfDate: today });
  const current = useStore.getState().tasks[0];
  assert.equal(current.status, "on_hold");
  assert.ok(current.progress <= 99);
  assert.ok(current.remainingDuration! > 0);
  useStore.getState().updateTask("a", { status: "in_progress", asOfDate: today });
  assert.equal(useStore.getState().tasks[0].status, "in_progress");
});

test("未着手で実績・件数0の報告は未着手を保つ", () => {
  useStore.setState({ tasks: [{ ...task(), status: "todo", actualDuration: 0, progress: 0, remainingDuration: 16 }], taskStatusLogs: [] });
  useStore.getState().updateTask("a", { quantityDone: 0, asOfDate: today });
  assert.equal(useStore.getState().tasks[0].status, "todo");
  assert.equal(useStore.getState().tasks[0].progress, 0);
});

for (const setting of ["quantityTotal", "duration"] as const) test(`${setting}の設定変更は今日に時間だけを記録し、過去・累計・今日の増分を保つ`, async t => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date(2026, 10, 30, 12) });
  const before = structuredClone(useStore.getState().taskStatusLogs);
  const pace = quantityPace(before);
  await useStore.getState().applyWbsUpdates([{ taskId: "a", updates: { [setting]: setting === "quantityTotal" ? 120 : 8 } }]);
  const state = useStore.getState();
  assert.deepEqual(state.taskStatusLogs.filter(log => log.date === yesterday), before);
  const current = state.taskStatusLogs.find(log => log.date === today)!;
  assert.equal(current.remainingDuration, setting === "quantityTotal" ? 12 : 4);
  assert.equal(current.progress, setting === "quantityTotal" ? 25 : 50);
  assert.equal(Object.hasOwn(current, "quantityDone"), false);
  assert.equal(state.tasks[0].quantityDone, 30);
  const yesterdayDone = quantityDoneForDate(state.tasks[0], yesterday, state.taskStatusLogs);
  const todayDone = quantityDoneForDate(state.tasks[0], today, state.taskStatusLogs);
  assert.equal(yesterdayDone, 30); // 「きのうまで 30 件」
  assert.equal(todayDone, 30);
  assert.equal(todayDone - yesterdayDone, 0);
  assert.equal(quantityPace(state.taskStatusLogs), pace);
  const report = buildDailyReport({ ...state, date: today, resourceId: "r", resourceName: "担当" });
  assert.ok(report.includes(`30 / ${state.tasks[0].quantityTotal} 件（きょう 0 件）、0.0 時間`));
  state.undo();
  assert.deepEqual(useStore.getState().taskStatusLogs, before);
});

test("設定変更で今日の時間ログが既にあれば行を増やさず更新する", t => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date(2026, 10, 30, 12) });
  const existing = { id: "t", taskId: "a", date: today, progress: 50, remainingDuration: 4 };
  useStore.setState({ taskStatusLogs: [previousLog(), existing] });
  useStore.getState().updateTask("a", { quantityTotal: 120 });
  assert.deepEqual(useStore.getState().taskStatusLogs, [previousLog(), { ...existing, progress: 25, remainingDuration: 12 }]);
});

test("Undoの通常の復元は過去の時間ログを再導出も追加もしない", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date(2026, 10, 30, 12) });
  const before = structuredClone(useStore.getState().taskStatusLogs);
  useStore.getState().updateTask("a", { quantityTotal: 120 });
  await Promise.resolve(); endUndoGroup();
  useStore.getState().undo();
  assert.deepEqual(useStore.getState().taskStatusLogs, before);
});

// 調査対象の既存の復元挙動を記録する。この依頼では復元の再導出規則は変えない。
for (const hasLog of [true, false]) test(`版復元の既存挙動: ${hasLog ? "過去の時間ログを再導出する" : "ログがなければ今日の時間ログを追加する"}`, t => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date(2026, 10, 30, 12) });
  const oldLog = { ...previousLog(), remainingDuration: 8, progress: 1 };
  useStore.setState({ versions: [{ id: "v", timestamp: "2026-11-29T00:00:00Z", author: "test", message: "test",
    data: { tasks: [{ ...task(), remainingDuration: 8, progress: 1 }], taskStatusLogs: hasLog ? [oldLog] : [] } }] });
  useStore.getState().restoreVersion("v");
  const logs = useStore.getState().taskStatusLogs;
  assert.equal(logs.length, 1);
  assert.equal(logs[0].date, hasLog ? yesterday : today);
  assert.equal(logs[0].remainingDuration, hasLog ? 4 : 16);
  assert.equal(logs[0].progress, hasLog ? 50 : 20);
  assert.equal(Object.hasOwn(logs[0], "quantityDone"), hasLog);
});

for (const route of ["load", "sync"] as const) test(`${route}の既存の復元処理も過去の時間ログを再導出する`, async t => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date(2026, 10, 30, 12) });
  const oldLog = { ...previousLog(), remainingDuration: 8, progress: 1 };
  if (route === "load") {
    const adapter = storageManager.getAdapter();
    t.mock.method(adapter, "loadProject", async () => ({ tasks: [task()], taskStatusLogs: [oldLog] }));
    t.mock.method(adapter, "listProjects", async () => [{ id: "saved", name: "saved" }]);
    useStore.setState({ saveDataNow: async () => {}, loadUserPreferences: () => {} });
    await useStore.getState().switchProject("saved");
  } else {
    useStore.setState({ taskStatusLogs: [oldLog] });
    const context = { actorId: "other", deviceId: "other", deviceSequence: 1, revision: {},
      scope: { kind: "project" as const, projectId: useStore.getState().currentProjectId! } };
    useStore.getState().applyRemoteOperations([createUpdateOperation(context, "task", "a", { name: "QAC" }, { name: "QAC変更" })]);
  }
  assert.deepEqual(useStore.getState().taskStatusLogs, [{ ...oldLog, remainingDuration: 4, progress: 50 }]);
});

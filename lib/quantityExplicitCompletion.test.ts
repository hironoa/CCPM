import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { endUndoGroup, useStore } from "./store.ts";
import { buildDailyReport } from "./dailyReport.ts";
import { deriveQuantityStatus } from "./quantityProgress.ts";
import { selectTodayTasks, selectCompletedTodayTasks } from "./todayTasks.ts";
import type { Task } from "./types.ts";
import { createUpdateOperation } from "./collaboration/operation-factory.ts";

const initial = useStore.getState();
const date = "2026-11-30";
let sequence = 0;
const task = (updates: Partial<Task> = {}): Task => ({ id: "a", name: "QAC", resourceId: "r", type: "regular", predecessors: [],
  duration: 16, actualDuration: 4, remainingDuration: 16, progress: 0, status: "todo", quantityTotal: 60, ...updates });
beforeEach(() => useStore.setState({ ...initial, currentProjectId: `explicit-${++sequence}`, tasks: [task()],
  dailyLogs: [], taskStatusLogs: [], resources: [{ id: "r", name: "担当", capacity: 8 }],
  isLoading: false, saveData: async () => {}, projectStartDate: new Date(2026, 10, 28) }));
afterEach(() => useStore.setState(initial));
const current = () => useStore.getState().tasks[0];
const update = (updates: Partial<Task>) => useStore.getState().updateTask("a", { ...updates, asOfDate: date });
const assertUnfinished = () => {
  assert.notEqual(current().status, "done");
  assert.ok(current().progress <= 99);
  assert.ok(current().remainingDuration! >= 0.01);
  const state = useStore.getState();
  assert.equal(selectTodayTasks(state.tasks, "r").active[0]?.id, "a");
  assert.equal(selectCompletedTodayTasks(state.tasks, "r", date, state.dailyLogs, state.taskStatusLogs).length, 0);
  const log = state.taskStatusLogs.find(log => log.taskId === "a" && log.date === date);
  if (log) { assert.ok(log.progress <= 99); assert.ok(log.remainingDuration >= 0.01); }
};
for (const [label, updates] of [
  ["全体到達", { quantityDone: 60 }], ["全体超過", { quantityDone: 70 }],
  ["実績が見積に到達", { actualDuration: 16 }], ["見積を実績へ減らす", { duration: 4 }],
  ["見積を実績未満へ減らす", { duration: 2 }], ["残りを手で0へ", { remainingDuration: 0 }],
  ["進捗を手で100へ", { progress: 100 }],
] satisfies [string, Partial<Task>][]) test(`${label}では完了にしない`, () => {
  update({ quantityDone: 30 });
  update(updates);
  assertUnfinished();
  if (updates.remainingDuration === 0 || updates.progress === 100) {
    assert.equal(current().progress, 99);
    assert.equal(current().remainingDuration, 0.01);
  }
});
test("60件を報告後、同じ日の30件への訂正で残り4へ戻る。完了は挟まない", () => {
  update({ quantityDone: 60 }); assertUnfinished();
  update({ quantityDone: 30 }); assertUnfinished();
  assert.equal(current().remainingDuration, 4);
  assert.equal(current().progress, 50);
});
for (const done of [24, 60]) test(`${done}/60で明示完了後は数値の変更で解かず、明示再開時だけ導き直す`, () => {
  update({ quantityDone: done });
  update({ status: "done" });
  assert.equal(current().status, "done");
  for (const updates of [{ quantityDone: 30 }, { quantityTotal: 120 }, { duration: 4 }, { actualDuration: 16 }] satisfies Partial<Task>[]) {
    update(updates);
    assert.equal(current().status, "done"); assert.equal(current().progress, 100); assert.equal(current().remainingDuration, 0);
  }
  useStore.getState().updateDailyLog("a", date, 80, 8, "r");
  assert.equal(current().status, "done"); assert.equal(current().remainingDuration, 0);
  update({ status: "in_progress" });
  assertUnfinished();
  const derived = deriveQuantityStatus(30, 120, 80, 4)!;
  assert.equal(current().remainingDuration, derived.remainingDuration);
  assert.equal(current().progress, derived.progress);
});
test("完了後の件数訂正も日報は30/60件・完了のまま", () => {
  update({ quantityDone: 60 }); update({ status: "done" }); update({ quantityDone: 30 });
  const report = buildDailyReport({ ...useStore.getState(), date, resourceId: "r", resourceName: "担当" });
  assert.match(report, /30 \/ 60 件、完了/);
});
test("状態ログ入力・再計算・資源均しでも自動完了を通さない", () => {
  update({ quantityDone: 60 });
  useStore.getState().updateTaskStatusLog("a", date, 100, 0);
  assertUnfinished();
  useStore.getState().recalculateSchedule(useStore.getState().projectStartDate);
  assertUnfinished();
  useStore.getState().autoSchedule();
  assertUnfinished();
});
test("新規追加のstatus:doneは明示完了の入口ではない", () => {
  useStore.getState().addTask({ name: "追加", duration: 8, quantityTotal: 60, status: "done" });
  const added = useStore.getState().tasks.at(-1)!;
  assert.notEqual(added.status, "done"); assert.ok(added.progress <= 99); assert.ok(added.remainingDuration! >= 0.01);
});
test("明示完了のUndo・Redoは共有確定処理を通して状態とログを復元する", async () => {
  update({ quantityDone: 60 });
  await Promise.resolve(); endUndoGroup();
  update({ status: "done" });
  await Promise.resolve(); endUndoGroup();
  assert.equal(current().status, "done");
  useStore.getState().undo(); assertUnfinished();
  useStore.getState().redo(); assert.equal(current().status, "done"); assert.equal(current().remainingDuration, 0);
});
test("同期した明示完了・明示再開も共有確定処理を通る", () => {
  update({ quantityDone: 60 });
  const context = { actorId: "other", deviceId: "other", deviceSequence: 1, revision: {},
    scope: { kind: "project" as const, projectId: useStore.getState().currentProjectId! } };
  useStore.getState().applyRemoteOperations([createUpdateOperation(context, "task", "a", { status: "in_progress", progress: 99, remainingDuration: 0.01 }, { status: "done", progress: 100, remainingDuration: 0 })]);
  assert.equal(current().status, "done");
  useStore.getState().applyRemoteOperations([createUpdateOperation({ ...context, deviceSequence: 2, revision: { other: 1 } }, "task", "a", { status: "done", progress: 100, remainingDuration: 0 }, { status: "in_progress", progress: 99, remainingDuration: 0.01 })]);
  assertUnfinished();
});
test("件数のある親の集計は100%・残り0を従来どおり保つ", () => {
  useStore.setState({ tasks: [task(), task({ id: "child", parentId: "a", quantityTotal: undefined, status: "done", progress: 100, remainingDuration: 0 })] });
  useStore.getState().recalculateSchedule(useStore.getState().projectStartDate);
  assert.equal(current().progress, 100);
  assert.equal(current().remainingDuration, 0);
});
for (const [done, completed, expected] of [[60, false, "60 / 60 件（きょう 12 件）、4.0 時間"], [60, true, "60 / 60 件、完了"], [24, true, "24 / 60 件、完了"]] as const) test(`日報: ${expected}`, () => {
  useStore.setState({ taskStatusLogs: [{ id: "y", taskId: "a", date: "2026-11-29", quantityDone: done - 12, progress: 20, remainingDuration: 8 }] });
  update({ quantityDone: done });
  useStore.getState().updateDailyLog("a", date, 4, 8, "r");
  if (completed) update({ status: "done" });
  const report = buildDailyReport({ ...useStore.getState(), date, resourceId: "r", resourceName: "担当" });
  assert.ok(report.includes(expected));
});

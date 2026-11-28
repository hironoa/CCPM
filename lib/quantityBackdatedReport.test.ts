import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { endUndoGroup, useStore } from "./store.ts";
import { quantityProgressUpdates } from "./quantityProgress.ts";
import { remainingForDate, selectTodayTasks } from "./todayTasks.ts";
import { buildDailyReport } from "./dailyReport.ts";
import type { Task } from "./types.ts";

const initial = useStore.getState();
const today = "2026-11-30";
const yesterday = "2026-11-29";
let sequence = 0;
const task = (): Task => ({ id: "a", name: "QAC", type: "regular", predecessors: [], resourceId: "r",
  duration: 16, actualDuration: 0, remainingDuration: 16, progress: 0, status: "todo", quantityTotal: 60 });
beforeEach(() => useStore.setState({ ...initial, tasks: [task()], dailyLogs: [], taskStatusLogs: [],
  isLoading: false, currentProjectId: `quantity-backdated-${++sequence}`, projectStartDate: new Date(2026, 10, 28), saveData: async () => {} }));
afterEach(() => useStore.setState(initial));
const report = (date: string) => buildDailyReport({ ...useStore.getState(), date, resourceId: "r", resourceName: "担当" });
const logFor = (date: string) => useStore.getState().taskStatusLogs.find(log => log.date === date)!;

// 状態ログだけが後日に存在しても、過去入力の時点で総実績由来の残りを渡さない。
test("時間だけの後日ログがある件数入力は履歴の入力として扱う", () => {
  const current = { ...task(), actualDuration: 4 };
  assert.deepEqual(quantityProgressUpdates(current, 30, yesterday,
    [{ id: "t", taskId: "a", date: today, progress: 20, remainingDuration: 16 }]),
  { quantityDone: 30, asOfDate: yesterday });
});

test("今日の実績後に昨日の件数を報告すると、入力日と最新日を各時点の実績で揃える", async () => {
  useStore.getState().updateDailyLog("a", today, 4, 8, "r");
  assert.equal(logFor(today).remainingDuration, 16);
  await Promise.resolve(); endUndoGroup();
  const before = structuredClone({ tasks: useStore.getState().tasks, taskStatusLogs: useStore.getState().taskStatusLogs });
  useStore.getState().updateTask("a", { quantityDone: 30, asOfDate: yesterday });
  const state = useStore.getState();
  assert.equal(state.tasks[0].quantityDone, 30);
  assert.equal(state.tasks[0].remainingDuration, 4);
  assert.equal(state.tasks[0].progress, 50);
  assert.equal(state.tasks[0].status, "in_progress");
  assert.equal(logFor(today).remainingDuration, 4);
  assert.equal(logFor(today).progress, 50);
  assert.equal(Object.hasOwn(logFor(today), "quantityDone"), false);
  assert.equal(remainingForDate(state.tasks[0], today, state.dailyLogs, state.taskStatusLogs), 4);
  assert.deepEqual(logFor(yesterday), { id: logFor(yesterday).id, taskId: "a", date: yesterday,
    quantityDone: 30, remainingDuration: 8, progress: 1 });
  assert.equal(selectTodayTasks(state.tasks, "r").active[0]?.id, "a");
  assert.match(report(today), /30 \/ 60 件（きょう 0 件）/);
  assert.match(report(yesterday), /30 \/ 60 件（きょう 30 件）/);
  await Promise.resolve(); endUndoGroup();
  useStore.getState().undo();
  assert.deepEqual(useStore.getState().tasks, before.tasks);
  assert.deepEqual(useStore.getState().taskStatusLogs, before.taskStatusLogs);
});

test("入力日に既存ログがあり後日の件数がなければ、その日までの実績で時間も訂正する", () => {
  useStore.getState().updateDailyLog("a", yesterday, 1, 8, "r");
  useStore.getState().updateDailyLog("a", today, 3, 8, "r");
  useStore.getState().updateTask("a", { quantityDone: 30, asOfDate: yesterday });
  assert.equal(logFor(yesterday).remainingDuration, 1);
  assert.equal(logFor(yesterday).progress, 50);
  assert.equal(logFor(today).remainingDuration, 4);
  assert.equal(useStore.getState().tasks[0].remainingDuration, 4);
});

test("中間ログは手動指定の履歴を判別できないため保持し、入力日と最新日だけを導く", () => {
  useStore.getState().updateDailyLog("a", yesterday, 2, 8, "r");
  useStore.getState().updateDailyLog("a", today, 2, 8, "r");
  const middle = structuredClone(logFor(yesterday));
  useStore.getState().updateTask("a", { quantityDone: 30, asOfDate: "2026-11-28" });
  assert.equal(logFor("2026-11-28").remainingDuration, 8);
  assert.equal(logFor("2026-11-28").quantityDone, 30);
  assert.deepEqual(logFor(yesterday), middle);
  assert.equal(logFor(today).remainingDuration, 4);
  assert.equal(useStore.getState().tasks[0].remainingDuration, 4);
});

for (const status of ["done", "on_hold"] as const) test(`後日に件数がない過去入力でも${status}を解かない`, () => {
  useStore.getState().updateDailyLog("a", today, 4, 8, "r");
  useStore.getState().updateTask("a", { status, asOfDate: today });
  useStore.getState().updateTask("a", { quantityDone: 30, asOfDate: yesterday });
  assert.equal(useStore.getState().tasks[0].status, status);
  assert.equal(logFor(today).remainingDuration, status === "done" ? 0 : 4);
  assert.equal(logFor(yesterday).remainingDuration, 8);
});

test("過去の件数報告では現在の手動上書きを保つ", () => {
  useStore.getState().updateDailyLog("a", today, 4, 8, "r");
  useStore.getState().updateTask("a", { remainingDuration: 10, asOfDate: today });
  useStore.getState().updateTask("a", { quantityDone: 30, asOfDate: yesterday });
  const current = useStore.getState().tasks[0];
  assert.equal(current.remainingOverridden, true);
  assert.equal(current.remainingDuration, 10);
  assert.equal(logFor(today).remainingDuration, 10);
  assert.equal(logFor(yesterday).remainingDuration, 8);
});

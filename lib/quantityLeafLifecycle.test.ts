import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { endUndoGroup, useStore } from "./store.ts";
import { parseTaskImportTsv } from "./taskImport.ts";
import { buildDailyReport } from "./dailyReport.ts";
import { ownLeafTasks, selectTodayTasks } from "./todayTasks.ts";
import { quantityDoneForDate } from "./quantityProgress.ts";
import { clearNotifications, getNotifications } from "./notifications.ts";
import type { Task } from "./types.ts";

const initial = useStore.getState();
let sequence = 0;
const date = "2026-11-30";
const task = (id = "a", updates: Partial<Task> = {}): Task => ({ id, name: id, duration: 16, actualDuration: 4,
  remainingDuration: 16, progress: 0, status: "todo", type: "regular", predecessors: [], resourceId: "r", quantityTotal: 60, ...updates });
beforeEach(() => {
  clearNotifications();
  useStore.setState({ ...initial, currentProjectId: `quantity-leaf-${++sequence}`, tasks: [task()], dailyLogs: [], taskStatusLogs: [],
    resources: [{ id: "r", name: "担当", capacity: 8 }], projectStartDate: new Date(2026, 10, 28), isLoading: false, saveData: async () => {} });
});
afterEach(() => { useStore.setState(initial); clearNotifications(); });
const byId = (id = "a") => useStore.getState().tasks.find(task => task.id === id)!;
const report = () => buildDailyReport({ ...useStore.getState(), date, resourceId: "r", resourceName: "担当" });

test("字下げで親になると子の集計を保ち、字上げ後は次の実績変更で件数へ戻る", () => {
  useStore.getState().updateTask("a", { quantityDone: 30, asOfDate: date });
  useStore.setState({ tasks: [...useStore.getState().tasks, task("child", { quantityTotal: undefined, duration: 8,
    actualDuration: 2, remainingDuration: 6, progress: 25, status: "in_progress" })] });
  useStore.getState().updateTask("child", { parentId: "a" });
  assert.equal(byId().actualDuration, 2);
  assert.equal(byId().remainingDuration, 6);
  assert.equal(byId().progress, byId("child").progress);
  assert.equal(byId().quantityTotal, 60);
  assert.equal(byId().quantityDone, 30);
  assert.equal(ownLeafTasks(useStore.getState().tasks, "r").some(task => task.id === "a"), false);
  assert.equal(selectTodayTasks(useStore.getState().tasks, "r").active.some(task => task.id === "a"), false);
  assert.doesNotMatch(report(), /・a[：（]/);

  useStore.getState().updateDailyLog("child", date, 3, 8, "r");
  assert.equal(byId().actualDuration, 3);
  assert.equal(byId().remainingDuration, byId("child").remainingDuration);
  assert.equal(byId().remainingDuration, 5);
  assert.equal(byId().progress, byId("child").progress);
  useStore.getState().updateTask("child", { parentId: undefined });
  assert.equal(byId().remainingDuration, 5); // 末端へ戻った瞬間には変えない。
  useStore.getState().updateTask("a", { actualDuration: 4, asOfDate: date });
  assert.equal(byId().remainingDuration, 4);
  assert.equal(byId().progress, 50);
  assert.equal(byId().quantityDone, 30);
});
test("親への件数報告APIでも子の集計を件数から上書きしない", () => {
  useStore.getState().updateTask("a", { quantityDone: 30, asOfDate: date });
  useStore.setState({ tasks: [...useStore.getState().tasks, task("child", { parentId: "a", quantityTotal: undefined,
    duration: 8, actualDuration: 2, remainingDuration: 6, progress: 25, status: "in_progress" })] });
  useStore.getState().recalculateSchedule(useStore.getState().projectStartDate);
  const before = structuredClone(byId());
  useStore.getState().updateTask("a", { quantityDone: 40, asOfDate: date });
  assert.deepEqual(byId(), before);
});
for (const route of ["today", "wbs"] as const) test(`${route}: 70/60の全体を120へ増やすと再開し、印を外してログを更新。Undo一度で完了へ戻る`, async () => {
  useStore.getState().updateTask("a", { quantityDone: 70, asOfDate: date });
  useStore.getState().updateTask("a", { remainingDuration: 0, asOfDate: date }); // 印があっても解除する。
  await Promise.resolve(); endUndoGroup();
  const beforeLogs = structuredClone(useStore.getState().taskStatusLogs);
  assert.equal(byId().status, "done");
  assert.equal(byId().remainingOverridden, true);
  if (route === "today") useStore.getState().updateTask("a", { quantityTotal: 120 });
  else await useStore.getState().applyWbsUpdates([{ taskId: "a", updates: { quantityTotal: 120, quantityUnit: "件" } }]);
  await Promise.resolve(); endUndoGroup();
  assert.equal(byId().status, "in_progress");
  assert.equal(byId().quantityDone, 70);
  assert.ok(byId().remainingDuration! > 0);
  assert.ok(byId().progress > 0 && byId().progress <= 99);
  assert.equal(Object.hasOwn(byId(), "remainingOverridden"), false);
  assert.equal(selectTodayTasks(useStore.getState().tasks, "r").active[0]?.id, "a");
  const latest = useStore.getState().taskStatusLogs.at(-1)!;
  assert.equal(latest.progress, byId().progress);
  assert.equal(latest.remainingDuration, byId().remainingDuration);
  useStore.getState().undo();
  assert.equal(byId().quantityTotal, 60);
  assert.equal(byId().status, "done");
  assert.equal(byId().progress, 100);
  assert.equal(byId().remainingDuration, 0);
  assert.equal(byId().remainingOverridden, true);
  assert.deepEqual(useStore.getState().taskStatusLogs, beforeLogs);
});
test("24/60で明示的に完了した作業の全体を80へ増やしても完了を保つ", () => {
  useStore.getState().updateTask("a", { quantityDone: 24, asOfDate: date });
  useStore.getState().updateTask("a", { status: "done", asOfDate: date });
  const beforeLogs = structuredClone(useStore.getState().taskStatusLogs);
  useStore.getState().updateTask("a", { quantityTotal: 80 });
  assert.equal(byId().status, "done");
  assert.equal(byId().progress, 100);
  assert.equal(byId().remainingDuration, 0);
  assert.deepEqual(useStore.getState().taskStatusLogs, beforeLogs);
});
for (const total of [25, 30]) test(`30/60の全体を${total}へ減らしても状態・時間・ログを変えない`, () => {
  useStore.getState().updateTask("a", { quantityDone: 30, asOfDate: date });
  const before = structuredClone(byId());
  const beforeLogs = structuredClone(useStore.getState().taskStatusLogs);
  useStore.getState().updateTask("a", { quantityTotal: total });
  assert.equal(byId().status, before.status);
  assert.equal(byId().progress, before.progress);
  assert.equal(byId().remainingDuration, before.remainingDuration);
  assert.ok(byId().remainingDuration! > 0);
  assert.deepEqual(useStore.getState().taskStatusLogs, beforeLogs);
  if (total < 30) assert.ok(getNotifications().some(notice => notice.message === "全体の件数より多くなっています。全体の件数を見直してください。"));
});
for (const actual of [0, 16, 1000000]) test(`量あり取り込み（実績${actual}）は0/60件の規則で初期化し完了にしない`, async () => {
  const parsed = parseTaskImportTsv(`タスク名\t見積\t実績\t量\t担当者\nQAC\t16\t${actual}\t60件\t担当`);
  await useStore.getState().importTaskRows(parsed.rows, "replace");
  const state = useStore.getState();
  const imported = state.tasks[0];
  assert.equal(imported.status, actual > 0 ? "in_progress" : "todo");
  assert.ok(imported.progress <= 99);
  assert.equal(imported.remainingDuration, 16);
  assert.equal(imported.quantityDone ?? 0, 0);
  assert.equal(quantityDoneForDate(imported, date, state.taskStatusLogs), 0);
  assert.equal(Object.hasOwn(imported, "remainingOverridden"), false);
  assert.equal(selectTodayTasks(state.tasks, "r").active[0]?.id, imported.id);
});
test("量なしの見積16・実績16の取り込みは従来どおり完了", async () => {
  const parsed = parseTaskImportTsv("タスク名\t見積\t実績\t担当者\nQAC\t16\t16\t担当");
  await useStore.getState().importTaskRows(parsed.rows, "replace");
  const imported = useStore.getState().tasks[0];
  assert.equal(imported.status, "done");
  assert.equal(imported.progress, 100);
  assert.equal(imported.remainingDuration, 0);
  assert.equal(Object.hasOwn(imported, "quantityTotal"), false);
});

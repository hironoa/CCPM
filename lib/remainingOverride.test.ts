import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { endUndoGroup, useStore } from "./store.ts";
import { parseQuantityInput } from "./quantityProgress.ts";
import { buildDailyReport } from "./dailyReport.ts";
import { selectCompletedTodayTasks, selectTodayTasks, remainingForDate, toLocalDateStr } from "./todayTasks.ts";
import { changeTodayTaskStatus, updateTodayDailyLog } from "./todayActions.ts";
import { createUpdateOperation } from "./collaboration/operation-factory.ts";
import { applyProjectOperations } from "./collaboration/shared-change.ts";
import type { Task } from "./types.ts";

const initial = useStore.getState();
let sequence = 0;
const date = "2026-11-30";
const task = (): Task => ({ id: "a", name: "QAC", resourceId: "r", type: "regular", predecessors: [],
  duration: 16, actualDuration: 0, remainingDuration: 16, progress: 0, status: "todo", quantityTotal: 60 });
beforeEach(() => useStore.setState({ ...initial, currentProjectId: `override-${++sequence}`, tasks: [task()],
  dailyLogs: [], taskStatusLogs: [], isLoading: false, saveData: async () => {}, projectStartDate: new Date(2026, 10, 28) }));
afterEach(() => useStore.setState(initial));
const reportQuantity = (done = 30) => useStore.getState().updateTask("a", { quantityDone: done, asOfDate: date });
const current = () => useStore.getState().tasks[0];
const assertAutomatic = (actual: number, remaining: number) => {
  assert.equal(current().actualDuration, actual);
  assert.equal(current().remainingDuration, remaining);
  assert.equal(Object.hasOwn(current(), "remainingOverridden"), false);
  assert.equal(current().status, "in_progress");
  const latest = useStore.getState().taskStatusLogs.filter(log => log.taskId === "a").sort((a, b) => b.date.localeCompare(a.date))[0];
  assert.equal(latest.remainingDuration, current().remainingDuration);
  assert.equal(latest.progress, current().progress);
};

test("きょうの件数→時間の順でも総実績で残りを再導出する", () => {
  reportQuantity();
  assert.equal(current().remainingDuration, 8);
  updateTodayDailyLog(useStore.getState, "a", date, 4, undefined, "r");
  assertAutomatic(4, 4);
  assert.equal(current().progress, 50);
});
test("タイムシートのupdateDailyLogでも同じ結果になる", () => {
  reportQuantity();
  useStore.getState().updateDailyLog("a", date, 4, 8, "r");
  assertAutomatic(4, 4);
});
test("手動指定は印を付けて残り10を保ち、次の件数報告で印を外す", () => {
  reportQuantity();
  useStore.getState().updateTask("a", { remainingDuration: 10, asOfDate: date });
  assert.equal(current().remainingOverridden, true);
  useStore.getState().updateDailyLog("a", date, 2, 8, "r");
  assert.equal(current().remainingDuration, 10);
  assert.equal(current().remainingOverridden, true);
  reportQuantity(40);
  assertAutomatic(2, 1);
  assert.equal(current().progress, 67);
});
test("add・updateById・removeById・deleteの全経路で最新ログと時間を揃える", () => {
  reportQuantity();
  useStore.getState().addDailyLog("a", date, 4, 8, "r");
  assertAutomatic(4, 4);
  const id = useStore.getState().dailyLogs[0].id;
  useStore.getState().updateDailyLogById(id, 6, 8);
  assertAutomatic(6, 6);
  useStore.getState().removeDailyLogById(id);
  assertAutomatic(0, 8);
  useStore.getState().addDailyLog("a", date, 2, 8, "r");
  assertAutomatic(2, 2);
  useStore.getState().deleteDailyLog(useStore.getState().dailyLogs[0].id);
  assertAutomatic(0, 8);
});
test("過去日の実績修正は現在を再導出し、過去の状態ログには触れない", () => {
  reportQuantity();
  const previous = { id: "p", taskId: "a", date: "2026-11-29", quantityDone: 10, progress: 20, remainingDuration: 12 };
  useStore.setState({ taskStatusLogs: [previous, ...useStore.getState().taskStatusLogs] });
  useStore.getState().updateDailyLog("a", "2026-11-29", 4, 8, "r");
  assertAutomatic(4, 4);
  assert.deepEqual(useStore.getState().taskStatusLogs[0], previous);
});
test("WBSの直接実績入力も同じ規則を使う", () => {
  reportQuantity();
  useStore.getState().updateTask("a", { actualDuration: 4, asOfDate: date });
  assertAutomatic(4, 4);
});
test("件数なしの実績連動・削除は従来の動作を維持し、印を付けない", () => {
  useStore.setState({ tasks: [{ ...task(), quantityTotal: undefined }] });
  useStore.getState().updateDailyLog("a", date, 4, 8, "r");
  assert.equal(current().actualDuration, 4);
  assert.equal(current().remainingDuration, 12);
  assert.equal(current().progress, 25);
  assert.equal(current().status, "in_progress");
  useStore.getState().updateTask("a", { remainingDuration: 10, asOfDate: date });
  assert.equal(Object.hasOwn(current(), "remainingOverridden"), false);
  useStore.getState().deleteDailyLog(useStore.getState().dailyLogs[0].id);
  assert.equal(current().actualDuration, 4); // deleteDailyLogの既存仕様
});
test("完了ログのない旧作業でも完了後に実績を足して完了を取り消さない", () => {
  useStore.setState({ tasks: [{ ...task(), status: "done", progress: 100, remainingDuration: 0 }] });
  useStore.getState().updateDailyLog("a", date, 4, 8, "r");
  assert.equal(current().status, "done");
  assert.equal(current().progress, 100);
  assert.equal(current().remainingDuration, 0);
  assert.equal(current().actualDuration, 4);
});
test("量の削除は印も消し、Undoで件数・印・状態ログを一度で復元する", async () => {
  reportQuantity();
  useStore.getState().updateTask("a", { remainingDuration: 10, asOfDate: date });
  await Promise.resolve(); endUndoGroup();
  const before = structuredClone({ tasks: useStore.getState().tasks, logs: useStore.getState().taskStatusLogs });
  await useStore.getState().applyWbsUpdates([{ taskId: "a", updates: parseQuantityInput("")! }]);
  assert.equal(Object.hasOwn(current(), "remainingOverridden"), false);
  useStore.getState().undo();
  assert.deepEqual(useStore.getState().tasks, before.tasks);
  assert.deepEqual(useStore.getState().taskStatusLogs, before.logs);
});
for (const method of ["today", "kanban", "remaining"] as const) test(`24/60で${method}の状態指定だけを明示完了とする`, () => {
  reportQuantity(24);
  if (method === "today") changeTodayTaskStatus(useStore.getState(), "a", date, "done");
  else useStore.getState().updateTask("a", method === "kanban" ? { status: "done", asOfDate: date } : { remainingDuration: 0, asOfDate: date });
  const state = useStore.getState();
  const text = buildDailyReport({ ...state, date, resourceId: "r", resourceName: "担当" });
  if (method === "remaining") {
    assert.match(text, /24 \/ 60 件（きょう 24 件）/);
    assert.equal(current().status, "in_progress");
    assert.equal(current().remainingDuration, 0.01);
    assert.equal(selectCompletedTodayTasks(state.tasks, "r", date, state.dailyLogs, state.taskStatusLogs).length, 0);
    assert.equal(selectTodayTasks(state.tasks, "r").active[0]?.id, "a");
  } else {
    assert.match(text, /24 \/ 60 件、完了/);
    assert.equal(selectTodayTasks(state.tasks, "r").active.length, 0);
    assert.equal(selectCompletedTodayTasks(state.tasks, "r", date, state.dailyLogs, state.taskStatusLogs)[0]?.id, "a");
    assert.equal(text.split("■ あしたの予定\n")[1].split("\n■")[0], "・なし");
  }
});
test("状態ログへ残りを入力するAPIも手動指定として扱う", () => {
  reportQuantity();
  useStore.getState().updateTaskStatusLog("a", date, 25, 10);
  assert.equal(current().remainingOverridden, true);
  useStore.getState().addDailyLog("a", date, 2, 8, "r");
  assert.equal(current().remainingDuration, 10);
});
test("印の付与・削除をJSONの差分とマージで往復する", () => {
  const context = { actorId: "u", deviceId: "d", deviceSequence: 1, revision: {}, scope: { kind: "project" as const, projectId: "p" } };
  const marked = createUpdateOperation(context, "task", "a", {}, { remainingOverridden: true });
  const added = applyProjectOperations({ tasks: [{ id: "a" }] }, JSON.parse(JSON.stringify([marked])));
  assert.deepEqual(added.data.tasks, [{ id: "a", remainingOverridden: true }]);
  const cleared = createUpdateOperation({ ...context, deviceSequence: 2, revision: { d: 1 } }, "task", "a", { remainingOverridden: true }, {});
  assert.deepEqual(cleared.changes, { remainingOverridden: null });
  const removed = applyProjectOperations(added.data, JSON.parse(JSON.stringify([cleared])));
  assert.deepEqual(removed.data.tasks, [{ id: "a" }]);
});

test("同じ残りの明示的なWBS確定でも印が付き、同じ件数の再報告で印が外れる", async () => {
  const today = toLocalDateStr(new Date());
  useStore.getState().updateTask("a", { quantityDone: 30, asOfDate: today });
  await useStore.getState().applyWbsUpdates([{ taskId: "a", updates: { remainingDuration: 8 } }]);
  assert.equal(current().remainingOverridden, true);
  useStore.getState().updateTask("a", { quantityDone: 30, asOfDate: today });
  assert.equal(Object.hasOwn(current(), "remainingOverridden"), false);
});
test("実績の増加後も199/200は丸めで完了せず、最新ログの残りは正", () => {
  useStore.setState({ tasks: [{ ...task(), quantityTotal: 200 }] });
  reportQuantity(199);
  useStore.getState().updateDailyLog("a", date, 4, 8, "r");
  assertAutomatic(4, 0.02);
  assert.equal(current().progress, 99);
});


test("翌日の実績ではその日に状態ログを作り、残り時間を二重に減算しない", () => {
  reportQuantity();
  const previous = structuredClone(useStore.getState().taskStatusLogs[0]);
  useStore.getState().updateDailyLog("a", "2026-12-01", 4, 8, "r");
  assertAutomatic(4, 4);
  assert.deepEqual(useStore.getState().taskStatusLogs[0], previous);
  assert.equal(remainingForDate(current(), "2026-12-01", useStore.getState().dailyLogs, useStore.getState().taskStatusLogs), 4);
});
test("復元は保存された残りをそのまま再生し、印の無い作業は次の入力から自動で導き直す", () => {
  const oldTask = { ...task(), actualDuration: 4, quantityDone: 30, remainingDuration: 8, progress: 1, status: "in_progress" as const };
  const oldLog = { id: "s", taskId: "a", date, quantityDone: 30, progress: 1, remainingDuration: 8 };
  useStore.setState({ versions: [{ id: "v", timestamp: "2026-11-30T00:00:00Z", author: "test", message: "test", data: { tasks: [oldTask], taskStatusLogs: [oldLog] } }] });
  useStore.getState().restoreVersion("v");
  assert.equal(current().remainingDuration, 8);
  assert.deepEqual(useStore.getState().taskStatusLogs, [oldLog]);
  useStore.getState().updateTask("a", { quantityDone: 40, asOfDate: date });
  assertAutomatic(4, 2);
  useStore.setState({ versions: [{ id: "manual", timestamp: "2026-11-30T00:00:00Z", author: "test", message: "test", data: {
    tasks: [{ ...oldTask, remainingOverridden: true, remainingDuration: 10 }], taskStatusLogs: [{ ...oldLog, remainingDuration: 10 }],
  } }] });
  useStore.getState().restoreVersion("manual");
  assert.equal(current().remainingOverridden, true);
  assert.equal(current().remainingDuration, 10);
});

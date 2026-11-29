import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { endUndoGroup, useStore } from "./store.ts";
import { changeTodayTaskStatus, setTomorrowPlan, updateTodayDailyLog } from "./todayActions.ts";
import { nextWorkingDate, selectCompletedTodayTasks, selectTomorrowPlan, tomorrowPlanIds } from "./todayTasks.ts";
import { buildDailyReport } from "./dailyReport.ts";
import type { Task } from "./types.ts";

const initial = useStore.getState();
let sequence = 0;
const date = "2026-11-30";
const task = (updates: Partial<Task> = {}): Task => ({ id: "a", name: "作業", duration: 16,
  status: "todo", progress: 0, remainingDuration: 16, actualDuration: 0,
  type: "regular", resourceId: "r", predecessors: [], ...updates });

beforeEach(() => {
  useStore.setState({ ...initial, currentProjectId: `today-setup-${++sequence}`,
    tasks: [task()], resources: [{ id: "r", name: "高橋", capacity: 8 }], dailyLogs: [], taskStatusLogs: [], dailyScrumRecords: {},
    isLoading: false, projectStartDate: new Date(2026, 10, 30), saveData: async () => {} });
  useStore.getState().recalculateSchedule(useStore.getState().projectStartDate);
  useStore.setState({ currentProjectId: `today-${sequence}` });
});
afterEach(() => { endUndoGroup(); useStore.setState(initial); });

for (const actual of [0, 4]) {
  test(`実績${actual}時間でも「終わった」で完了・残り0・進捗100になりUndoで戻る`, async () => {
    useStore.setState({ tasks: [task({ actualDuration: actual })] });
    useStore.setState({ currentProjectId: `done-${sequence}` });
    const before = structuredClone(useStore.getState().tasks);
    changeTodayTaskStatus(useStore.getState(), "a", date, "done");
    assert.equal(useStore.getState().tasks[0].status, "done");
    assert.equal(useStore.getState().tasks[0].remainingDuration, 0);
    assert.equal(useStore.getState().tasks[0].progress, 100);
    assert.equal(useStore.getState().taskStatusLogs[0].date, date);
    await Promise.resolve();
    useStore.getState().undo();
    assert.deepEqual(useStore.getState().tasks, before);
    assert.deepEqual(useStore.getState().taskStatusLogs, []);
  });
}
test("始めるは未予定でも今日やることへ明示的に追加し、Undoで両方戻る", async () => {
  useStore.getState().getOrCreateDailyScrumRecord(date);
  useStore.getState().updateDailyScrumPlan(date, "r", [], []);
  await Promise.resolve(); endUndoGroup();
  const before = structuredClone(useStore.getState().tasks);
  changeTodayTaskStatus(useStore.getState(), "a", date, "in_progress");
  assert.equal(useStore.getState().tasks[0].status, "in_progress");
  assert.deepEqual(useStore.getState().dailyScrumRecords[date].resourcePlans.r, { plannedTaskIds: ["a"], blockedTaskIds: [] });
  await Promise.resolve();
  useStore.getState().undo();
  assert.deepEqual(useStore.getState().tasks, before);
  assert.deepEqual(useStore.getState().dailyScrumRecords[date].resourcePlans.r, { plannedTaskIds: [], blockedTaskIds: [] });
});
test("困っているは保留と理由・保留列を記録し、1回のUndoで戻る", async () => {
  const before = structuredClone(useStore.getState().tasks);
  changeTodayTaskStatus(useStore.getState(), "a", date, "on_hold", "返事を待っている");
  assert.equal(useStore.getState().tasks[0].status, "on_hold");
  assert.equal(useStore.getState().tasks[0].onHoldReason, "返事を待っている");
  assert.deepEqual(useStore.getState().dailyScrumRecords[date].resourcePlans.r, { plannedTaskIds: [], blockedTaskIds: ["a"] });
  await Promise.resolve();
  useStore.getState().undo();
  assert.deepEqual(useStore.getState().tasks, before);
  assert.deepEqual(useStore.getState().dailyScrumRecords[date].resourcePlans.r.blockedTaskIds, []);
});
test("再開するで進行中と今日やることへ戻り、Undoで保留・理由・保留列へ戻る", async () => {
  changeTodayTaskStatus(useStore.getState(), "a", date, "on_hold", "回答待ち");
  await Promise.resolve(); endUndoGroup();
  const before = structuredClone(useStore.getState().tasks);
  changeTodayTaskStatus(useStore.getState(), "a", date, "in_progress");
  assert.equal(useStore.getState().tasks[0].status, "in_progress");
  assert.deepEqual(useStore.getState().dailyScrumRecords[date].resourcePlans.r, { plannedTaskIds: ["a"], blockedTaskIds: [] });
  await Promise.resolve();
  useStore.getState().undo();
  assert.deepEqual(useStore.getState().tasks, before);
  assert.deepEqual(useStore.getState().dailyScrumRecords[date].resourcePlans.r, { plannedTaskIds: [], blockedTaskIds: ["a"] });
});
test("状態変更は別の担当者の計画や他の作業を消さない", () => {
  useStore.setState({ dailyScrumRecords: { [date]: { date, goals: { "r-a": "目標" }, resourcePlans: {
    r: { plannedTaskIds: ["b", "a"], blockedTaskIds: ["c"] }, other: { plannedTaskIds: ["d"], blockedTaskIds: [] },
  } } } });
  changeTodayTaskStatus(useStore.getState(), "a", date, "on_hold", "確認待ち");
  assert.deepEqual(useStore.getState().dailyScrumRecords[date].resourcePlans.r, { plannedTaskIds: ["b"], blockedTaskIds: ["c", "a"] });
  assert.deepEqual(useStore.getState().dailyScrumRecords[date].resourcePlans.other, { plannedTaskIds: ["d"], blockedTaskIds: [] });
  assert.deepEqual(useStore.getState().dailyScrumRecords[date].goals, { "r-a": "目標" });
});
test("実績更新はタイムシートと同じ担当別の合算と残り計算を使う", () => {
  useStore.getState().updateDailyLog("a", date, 2, 9, "other");
  useStore.getState().updateDailyLog("a", date, 4, undefined, "r");
  useStore.getState().updateTask("a", { remainingDuration: 12, asOfDate: date });
  assert.equal(useStore.getState().tasks[0].actualDuration, 6);
  assert.equal(useStore.getState().tasks[0].remainingDuration, 12);
  assert.equal(useStore.getState().dailyLogs.find(log => log.resourceId === "other")?.hours, 2);
  assert.equal(useStore.getState().taskStatusLogs[0].date, date);
});

test("同じ保留理由で確定し直しても保存・状態ログ・朝会記録を更新しない", () => {
  let saves = 0;
  useStore.setState({ tasks: [task({ status: "on_hold", onHoldReason: "回答待ち" })], saveData: async () => { saves += 1; } });
  changeTodayTaskStatus(useStore.getState(), "a", date, "on_hold", "回答待ち");
  assert.equal(saves, 0);
  assert.deepEqual(useStore.getState().taskStatusLogs, []);
  assert.deepEqual(useStore.getState().dailyScrumRecords, {});
});

for (const logDate of ["2026-11-29", "2026-11-30", "2026-12-01"]) {
  test(`完了ログのある作業の${logDate}の実績を追記・削除しても完了・残り0・進捗100を維持する`, () => {
    changeTodayTaskStatus(useStore.getState(), "a", date, "done");
    const statuses = structuredClone(useStore.getState().taskStatusLogs);
    for (const hours of [4, 2, 0]) {
      // 既存ストアそのものの連動を確認。通常の完了データでは補正不要。
      useStore.getState().updateDailyLog("a", logDate, hours, undefined, "r");
      const updated = useStore.getState().tasks[0];
      assert.equal(updated.status, "done");
      assert.equal(updated.remainingDuration, 0);
      assert.equal(updated.progress, 100);
      assert.equal(updated.actualDuration, hours);
      assert.deepEqual(useStore.getState().taskStatusLogs, statuses);
    }
  });
}
test("完了ログが欠落した旧データは既存実績更新で再開するが、きょうの入力では完了を維持する", () => {
  const old = task({ status: "done", progress: 100, remainingDuration: 0 });
  useStore.setState({ tasks: [old] });
  useStore.getState().updateDailyLog("a", date, 4, undefined, "r");
  assert.equal(useStore.getState().tasks[0].status, "in_progress");
  useStore.setState({ tasks: [old], dailyLogs: [], taskStatusLogs: [] });
  updateTodayDailyLog(useStore.getState, "a", date, 4, undefined, "r");
  const updated = useStore.getState().tasks[0];
  assert.equal(updated.status, "done");
  assert.equal(updated.progress, 100);
  assert.equal(updated.remainingDuration, 0);
  assert.equal(updated.actualDuration, 4);
});
test("終わった→実績→コメントが完了区画と日報に反映される", () => {
  changeTodayTaskStatus(useStore.getState(), "a", date, "done");
  let state = useStore.getState();
  assert.deepEqual(selectCompletedTodayTasks(state.tasks, "r", date, state.dailyLogs, state.taskStatusLogs).map(task => task.id), ["a"]);
  updateTodayDailyLog(useStore.getState, "a", date, 4, undefined, "r");
  useStore.getState().addTaskComment("a", "確認まで終わりました");
  state = useStore.getState();
  const reportDate = state.tasks[0].comments![0].createdAt;
  const commentDay = new Date(reportDate);
  const localDate = `${commentDay.getFullYear()}-${String(commentDay.getMonth() + 1).padStart(2, "0")}-${String(commentDay.getDate()).padStart(2, "0")}`;
  const build = (selectedDate: string) => buildDailyReport({ date: selectedDate, resourceId: "r", resourceName: "高橋", ...state });
  assert.match(build(date), /・作業：4.0 時間、完了/);
  assert.match(build(date), /・作業時間 4.0 時間/);
  // コメントは既存アクションの投稿日時で記録される。
  assert.match(build(localDate), /・作業：確認まで終わりました/);
});
test("残り0で自動完了した作業も完了区画から実績を追記できる", () => {
  useStore.getState().updateDailyLog("a", "2026-11-29", 4, undefined, "r");
  useStore.getState().updateTask("a", { remainingDuration: 0, asOfDate: date });
  let state = useStore.getState();
  assert.equal(state.tasks[0].status, "done");
  assert.equal(selectCompletedTodayTasks(state.tasks, "r", date, state.dailyLogs, state.taskStatusLogs).length, 1);
  updateTodayDailyLog(useStore.getState, "a", date, 3, undefined, "r");
  state = useStore.getState();
  assert.equal(state.tasks[0].status, "done");
  assert.equal(state.tasks[0].remainingDuration, 0);
  assert.equal(state.tasks[0].progress, 100);
  assert.equal(state.tasks[0].actualDuration, 7);
});
test("終わっていなかったは再開と同じ経路で進行中へ戻り、Undoで完了へ戻る", async () => {
  changeTodayTaskStatus(useStore.getState(), "a", date, "done");
  await Promise.resolve(); endUndoGroup();
  changeTodayTaskStatus(useStore.getState(), "a", date, "in_progress");
  let state = useStore.getState();
  assert.equal(state.tasks[0].status, "in_progress");
  assert.equal(selectCompletedTodayTasks(state.tasks, "r", date, state.dailyLogs, state.taskStatusLogs).length, 0);
  assert.deepEqual(state.dailyScrumRecords[date].resourcePlans.r.plannedTaskIds, ["a"]);
  await Promise.resolve();
  state.undo();
  assert.equal(useStore.getState().tasks[0].status, "done");
});

test("あしたの予定は次の営業日に書き、保留・他人の予定・当日の記録を保つ", () => {
  const planDate = nextWorkingDate("2026-11-20");
  const blocked = ["held"];
  const other = { plannedTaskIds: ["other-task"], blockedTaskIds: ["other-held"] };
  const todayRecord = { date, goals: {}, resourcePlans: { r: { plannedTaskIds: ["a"], blockedTaskIds: [] } } };
  useStore.setState({ tasks: [task(), task({ id: "b", name: "選んだ作業" })], dailyScrumRecords: {
    [date]: todayRecord,
    [planDate]: { date: planDate, goals: { "r-a": "目標" }, resourcePlans: {
      r: { plannedTaskIds: ["a"], blockedTaskIds: blocked }, other,
    } },
  } });
  setTomorrowPlan(useStore.getState(), "r", planDate, ["b"]);
  const state = useStore.getState();
  assert.equal(planDate, "2026-11-24");
  assert.deepEqual(state.dailyScrumRecords[planDate].resourcePlans.r.plannedTaskIds, ["b"]);
  assert.equal(state.dailyScrumRecords[planDate].resourcePlans.r.blockedTaskIds, blocked);
  assert.equal(state.dailyScrumRecords[planDate].resourcePlans.other, other);
  assert.equal(state.dailyScrumRecords[date], todayRecord);
  assert.deepEqual(state.dailyScrumRecords[planDate].goals, { "r-a": "目標" });
  const report = buildDailyReport({ ...state, date: "2026-11-20", resourceId: "r", resourceName: "高橋" });
  assert.equal(report.split("■ あしたの予定\n")[1].split("\n■")[0], "・選んだ作業");
});

test("あしたの記録がなければ作成し、自動で入った保留を保つ", () => {
  const planDate = nextWorkingDate(date);
  useStore.setState({ tasks: [task(), task({ id: "held", status: "on_hold" })] });
  setTomorrowPlan(useStore.getState(), "r", planDate, ["a"]);
  assert.deepEqual(useStore.getState().dailyScrumRecords[planDate].resourcePlans.r, {
    plannedTaskIds: ["a"], blockedTaskIds: ["held"],
  });
});

test("あしたの予定を全解除して保存すると朝会記録と日報の自動3件が一致する", () => {
  useStore.setState({ tasks: [task(), task({ id: "b" }), task({ id: "c" }), task({ id: "d" })] });
  const before = useStore.getState();
  const plan = selectTomorrowPlan(before.tasks, "r", date, before.dailyScrumRecords);
  setTomorrowPlan(before, "r", plan.date, tomorrowPlanIds(plan.candidates, new Set()));
  const state = useStore.getState();
  const selected = selectTomorrowPlan(state.tasks, "r", date, state.dailyScrumRecords);
  const savedIds = state.dailyScrumRecords[plan.date].resourcePlans.r.plannedTaskIds;
  assert.equal(plan.date, nextWorkingDate(date));
  assert.deepEqual(savedIds, ["a", "b", "c"]);
  assert.deepEqual(savedIds, selected.tasks.map(task => task.id));
});

test("担当者の予定がなければ空の保留一覧で作り、全解除は日報を自動選択へ戻す", () => {
  const planDate = nextWorkingDate(date);
  useStore.setState({ dailyScrumRecords: { [planDate]: { date: planDate, resourcePlans: {}, goals: {} } } });
  setTomorrowPlan(useStore.getState(), "r", planDate, []);
  const state = useStore.getState();
  assert.deepEqual(state.dailyScrumRecords[planDate].resourcePlans.r, { plannedTaskIds: [], blockedTaskIds: [] });
  const report = buildDailyReport({ ...state, date, resourceId: "r", resourceName: "高橋" });
  assert.equal(report.split("■ あしたの予定\n")[1].split("\n■")[0], "・作業");
});

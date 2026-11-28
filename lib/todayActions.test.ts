import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { endUndoGroup, useStore } from "./store.ts";
import { changeTodayTaskStatus } from "./todayActions.ts";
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

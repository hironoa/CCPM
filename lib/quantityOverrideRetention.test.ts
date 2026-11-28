import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { useStore } from "./store.ts";
import { remainingForDate } from "./todayTasks.ts";
import type { Task } from "./types.ts";

const initial = useStore.getState();
const date = "2026-11-30";
let sequence = 0;
const task = (): Task => ({ id: "a", name: "QAC", type: "regular", predecessors: [], resourceId: "r",
  duration: 16, actualDuration: 4, remainingDuration: 16, progress: 0, status: "in_progress", quantityTotal: 60 });
beforeEach(() => {
  useStore.setState({ ...initial, tasks: [task()], taskStatusLogs: [], dailyLogs: [], isLoading: false,
    currentProjectId: `quantity-retention-${++sequence}`, projectStartDate: new Date(2026, 10, 28), saveData: async () => {} });
  useStore.getState().updateTask("a", { quantityDone: 30, asOfDate: date });
  useStore.getState().updateTask("a", { remainingDuration: 10, asOfDate: date });
});
afterEach(() => useStore.setState(initial));
const assertRetained = (actual: number, remaining = 10) => {
  const state = useStore.getState();
  const current = state.tasks[0];
  assert.equal(current.remainingOverridden, true);
  assert.equal(current.remainingDuration, remaining);
  assert.equal(current.actualDuration, actual);
  assert.equal(current.progress, Math.round(actual / (actual + remaining) * 100));
  assert.equal(current.status, "in_progress");
  const latest = [...state.taskStatusLogs].sort((a, b) => b.date.localeCompare(a.date))[0];
  assert.equal(latest.remainingDuration, remaining);
  assert.equal(latest.progress, current.progress);
  assert.equal(remainingForDate(current, date, state.dailyLogs, state.taskStatusLogs), remaining);
};

for (const duration of [8, 2]) test(`WBSで見積を${duration}へ変更しても手動の残り10と状態ログを保持する`, async () => {
  const before = structuredClone(useStore.getState().taskStatusLogs);
  await useStore.getState().applyWbsUpdates([{ taskId: "a", updates: { duration } }]);
  assertRetained(4);
  assert.deepEqual(useStore.getState().taskStatusLogs, before);
});

test("最新ログが過去日でも、見積変更でそのログを書き換えず今日のログも追加しない", t => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date(2026, 11, 1, 12) });
  const before = structuredClone(useStore.getState().taskStatusLogs);
  useStore.getState().updateTask("a", { duration: 8 });
  assertRetained(4);
  assert.deepEqual(useStore.getState().taskStatusLogs, before);
});

test("全体件数の変更でも手動の残り10を保ち、余計なログを書かない", () => {
  const before = structuredClone(useStore.getState().taskStatusLogs);
  useStore.getState().updateTask("a", { quantityTotal: 120 });
  assertRetained(4);
  assert.deepEqual(useStore.getState().taskStatusLogs, before);
});

test("直接の実績変更では残り10を保ち、進捗だけ実績と保持した残りから更新する", () => {
  useStore.getState().updateTask("a", { actualDuration: 6, asOfDate: date });
  assertRetained(6);
});

test("日次実績の追加・更新・削除の全アクションで手動の残り10を保つ", () => {
  useStore.getState().updateDailyLog("a", date, 4, 8, "r");
  assertRetained(4);
  useStore.getState().addDailyLog("a", date, 2, 12, "r");
  assertRetained(6);
  const id = useStore.getState().dailyLogs.at(-1)!.id;
  useStore.getState().updateDailyLogById(id, 3, 12);
  assertRetained(7);
  useStore.getState().removeDailyLogById(id);
  assertRetained(4);
  useStore.getState().deleteDailyLog(useStore.getState().dailyLogs[0].id);
  assertRetained(0);
});

test("残り時間の再入力は新しい手動値を受け入れ、件数報告では手動値を解除する", () => {
  useStore.getState().updateDailyLog("a", date, 4, 8, "r");
  useStore.getState().updateTask("a", { remainingDuration: 12, asOfDate: date });
  assertRetained(4, 12);
  useStore.getState().updateTaskStatusLog("a", date, 22, 14);
  assertRetained(4, 14);
  useStore.getState().updateTask("a", { quantityDone: 40, asOfDate: date });
  const current = useStore.getState().tasks[0];
  assert.equal(Object.hasOwn(current, "remainingOverridden"), false);
  assert.equal(current.remainingDuration, 2);
});

test("手動の残りを保持する見積変更でも保留を解除しない", () => {
  useStore.getState().updateTask("a", { status: "on_hold", asOfDate: date });
  useStore.getState().updateTask("a", { duration: 2 });
  assert.equal(useStore.getState().tasks[0].status, "on_hold");
  assert.equal(useStore.getState().tasks[0].remainingDuration, 10);
  assert.equal(useStore.getState().tasks[0].progress, 29);
});

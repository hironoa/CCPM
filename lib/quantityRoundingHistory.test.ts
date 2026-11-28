import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { useStore } from "./store.ts";
import { deriveQuantityRemaining, deriveQuantityStatus, quantityStatusForDate } from "./quantityProgress.ts";
import { selectTodayTasks, remainingForDate } from "./todayTasks.ts";
import { buildDailyReport } from "./dailyReport.ts";
import type { Task, TaskStatusLog } from "./types.ts";

const initial = useStore.getState();
let sequence = 0;
const task = (updates: Partial<Task> = {}): Task => ({ id: "a", name: "QAC", resourceId: "r", duration: 16,
  actualDuration: 4, remainingDuration: 16, progress: 0, status: "todo", type: "regular", predecessors: [], quantityTotal: 200, ...updates });
beforeEach(() => useStore.setState({ ...initial, currentProjectId: `quantity-rounding-${++sequence}`, tasks: [task()],
  dailyLogs: [], taskStatusLogs: [], isLoading: false, projectStartDate: new Date(2026, 10, 28), saveData: async () => {} }));
afterEach(() => useStore.setState(initial));
const report = (date: string) => buildDailyReport({ ...useStore.getState(), date, resourceId: "r", resourceName: "担当" });
const completedLog = (): TaskStatusLog => ({ id: "today", taskId: "a", date: "2026-11-30", quantityDone: 60, progress: 100, remainingDuration: 0 });
const setupCompleted = (previous: TaskStatusLog[] = []) => {
  const current = task({ quantityTotal: 60, quantityDone: 60, status: "done", progress: 100, remainingDuration: 0 });
  useStore.setState({ tasks: [current], taskStatusLogs: [...previous, completedLog()], currentProjectId: `quantity-history-${sequence}` });
  return current;
};

test("純関数: 全体到達後も未完了用の残り0.01以上・進捗99以下を返す", () => {
  assert.deepEqual(deriveQuantityStatus(199, 200, 4, 16), { progress: 99, remainingDuration: 0.02 });
  assert.deepEqual(deriveQuantityStatus(200, 200, 4, 16), { progress: 99, remainingDuration: 0.01 });
  assert.deepEqual(deriveQuantityStatus(1, 1000, 0.1, 16), { progress: 1, remainingDuration: 99.9 });
  assert.equal(deriveQuantityRemaining(999, 1000, 0.01, 16), 0.01);
  assert.equal(deriveQuantityStatus(1, 0, 4, 16), null);
});
test("199/200は進行中・進捗99で残り0.02を保持し、きょうの候補から外れない", () => {
  useStore.getState().updateTask("a", { quantityDone: 199, asOfDate: "2026-11-30" });
  const state = useStore.getState();
  assert.equal(state.tasks[0].status, "in_progress");
  assert.equal(state.tasks[0].progress, 99);
  assert.equal(state.tasks[0].remainingDuration, 0.02);
  assert.deepEqual(state.taskStatusLogs.map(({ id, ...log }) => log), [{ taskId: "a", date: "2026-11-30", quantityDone: 199, progress: 99, remainingDuration: 0.02 }]);
  assert.equal(selectTodayTasks(state.tasks, "r").active[0]?.id, "a");
  useStore.getState().updateTask("a", { quantityDone: 200, asOfDate: "2026-11-30" });
  assert.equal(useStore.getState().tasks[0].status, "in_progress");
  assert.equal(useStore.getState().tasks[0].progress, 99);
  assert.equal(useStore.getState().tasks[0].remainingDuration, 0.01);
});
test("1/1000・実績0.1は進捗0へ丸まらず、未着手に戻らない", () => {
  useStore.setState({ tasks: [task({ quantityTotal: 1000, actualDuration: 0.1, status: "in_progress" })] });
  useStore.getState().updateTask("a", { quantityDone: 1, asOfDate: "2026-11-30" });
  assert.equal(useStore.getState().tasks[0].status, "in_progress");
  assert.equal(useStore.getState().tasks[0].progress, 1);
});
test("残りが小数第2位で0に丸まる件数報告も0.01を保持する", () => {
  useStore.setState({ tasks: [task({ quantityTotal: 1000, actualDuration: 0.01 })] });
  useStore.getState().updateTask("a", { quantityDone: 999, asOfDate: "2026-11-30" });
  assert.equal(useStore.getState().tasks[0].remainingDuration, 0.01);
  assert.equal(useStore.getState().tasks[0].status, "in_progress");
});
for (const manual of ["status", "remainingDuration"] as const) test(`件数未達では${manual}が状態の完了を指定した場合だけ完了にする`, () => {
  useStore.getState().updateTask("a", { quantityDone: 199, asOfDate: "2026-11-30" });
  useStore.getState().updateTask("a", manual === "status" ? { status: "done", asOfDate: "2026-11-30" } : { remainingDuration: 0, asOfDate: "2026-11-30" });
  assert.equal(useStore.getState().tasks[0].status, manual === "status" ? "done" : "in_progress");
  assert.equal(useStore.getState().tasks[0].remainingDuration, manual === "status" ? 0 : 0.01);
});
test("件数なしの進捗丸め・完了連動を変えない", () => {
  useStore.setState({ tasks: [task({ quantityTotal: undefined })] });
  useStore.getState().updateTask("a", { remainingDuration: 0.02, asOfDate: "2026-11-30" });
  assert.equal(useStore.getState().tasks[0].status, "done");
  assert.equal(useStore.getState().tasks[0].progress, 100);
  assert.equal(useStore.getState().tasks[0].remainingDuration, 0);
});
test("過去日に履歴なしで12件を追記しても、現在と後日の完了記録を過去へコピーしない", () => {
  const current = setupCompleted();
  useStore.getState().updateTask("a", { quantityDone: 12, asOfDate: "2026-11-29" });
  const state = useStore.getState();
  const added = state.taskStatusLogs.find(log => log.date === "2026-11-29")!;
  assert.equal(added.progress, 1);
  assert.equal(added.remainingDuration, 12.8);
  assert.equal(remainingForDate(current, "2026-11-29", [], state.taskStatusLogs), 12.8);
  assert.deepEqual(state.tasks[0], current);
  assert.deepEqual(state.taskStatusLogs.find(log => log.id === "today"), completedLog());
  assert.match(report("2026-11-29"), /QAC：12 \/ 60 件（きょう 12 件）/);
  assert.doesNotMatch(report("2026-11-29"), /、完了/);
  assert.match(report("2026-11-30"), /60 \/ 60 件、完了/);
});
test("過去日の新規ログは直近の先行状態ログから時間・進捗をそのまま引き継ぐ", () => {
  const earlier: TaskStatusLog[] = [
    { id: "old", taskId: "a", date: "2026-11-27", progress: 10, remainingDuration: 14 },
    { id: "previous", taskId: "a", date: "2026-11-28", progress: 35, remainingDuration: 9 },
  ];
  const current = setupCompleted(earlier);
  useStore.getState().updateTask("a", { quantityDone: 12, asOfDate: "2026-11-29" });
  const state = useStore.getState();
  const added = state.taskStatusLogs.find(log => log.date === "2026-11-29")!;
  assert.equal(added.progress, 35);
  assert.equal(added.remainingDuration, 9);
  assert.deepEqual(state.taskStatusLogs.filter(log => log.date !== "2026-11-29"), [...earlier, completedLog()]);
  assert.deepEqual(state.tasks[0], current);
});
test("先行状態ログが無ければその日以前の日次実績だけを使い、後日の実績を除外する", () => {
  setupCompleted();
  const dailyLogs = [
    { id: "l1", taskId: "a", date: "2026-11-28", hours: 1 },
    { id: "l2", taskId: "a", date: "2026-11-29", hours: 2 },
    { id: "l3", taskId: "a", date: "2026-11-30", hours: 99 },
  ];
  useStore.setState({ dailyLogs });
  assert.deepEqual(quantityStatusForDate(useStore.getState().tasks[0], 12, "2026-11-29", dailyLogs, [completedLog()]), { progress: 20, remainingDuration: 12 });
  useStore.getState().updateTask("a", { quantityDone: 12, asOfDate: "2026-11-29" });
  const added = useStore.getState().taskStatusLogs.find(log => log.date === "2026-11-29")!;
  assert.equal(added.progress, 20);
  assert.equal(added.remainingDuration, 12);
});
test("既存の過去日ログを直すときは件数だけを変更し、他の日は変更しない", () => {
  const previous: TaskStatusLog = { id: "previous", taskId: "a", date: "2026-11-29", progress: 35, remainingDuration: 9, quantityDone: 10 };
  const current = setupCompleted([previous]);
  useStore.getState().updateTask("a", { quantityDone: 12, asOfDate: "2026-11-29" });
  assert.deepEqual(useStore.getState().taskStatusLogs, [{ ...previous, quantityDone: 12 }, completedLog()]);
  assert.deepEqual(useStore.getState().tasks[0], current);
});
test("件数未達でもその日に明示的な完了ログがあれば日報で完了とする", () => {
  const malformed: TaskStatusLog = { id: "bad", taskId: "a", date: "2026-11-29", progress: 100, remainingDuration: 0, quantityDone: 12 };
  setupCompleted([malformed]);
  assert.match(report("2026-11-29"), /12 \/ 60 件、完了/);
  // 件数を持たない作業の日報は従来のログ判定のまま。
  useStore.setState({ tasks: [task({ quantityTotal: undefined, status: "done", progress: 100, remainingDuration: 0 })] });
  assert.match(report("2026-11-29"), /QAC：0.0 時間、完了/);
});

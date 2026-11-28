import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { endUndoGroup, useStore } from "./store.ts";
import { laterQuantityConflict, parseQuantityInput, quantityDoneForDate, quantityProgressUpdates, synchronizeQuantityDone } from "./quantityProgress.ts";
import { parseTaskImportTsv } from "./taskImport.ts";
import { buildDailyReport } from "./dailyReport.ts";
import { clearNotifications, getNotifications } from "./notifications.ts";
import { diffProjectData, applyProjectOperations } from "./collaboration/shared-change.ts";
import { createUpdateOperation } from "./collaboration/operation-factory.ts";
import type { Task, TaskStatusLog } from "./types.ts";

const initial = useStore.getState();
let sequence = 0;
const task = (): Task => ({ id: "a", name: "QAC", duration: 16, actualDuration: 4, remainingDuration: 6,
  status: "in_progress", progress: 40, type: "regular", predecessors: [], resourceId: "r",
  quantityTotal: 60, quantityUnit: "件", quantityDone: 24 });
const logs = (): TaskStatusLog[] => [
  { id: "y", taskId: "a", date: "2026-11-29", quantityDone: 12, progress: 25, remainingDuration: 12 },
  { id: "t", taskId: "a", date: "2026-11-30", quantityDone: 24, progress: 40, remainingDuration: 6 },
];
beforeEach(() => {
  clearNotifications();
  useStore.setState({ ...initial, tasks: [task()], taskStatusLogs: logs(), dailyLogs: [], isLoading: false,
    currentProjectId: `quantity-consistency-${++sequence}`, projectStartDate: new Date(2026, 10, 28), saveData: async () => {} });
});
afterEach(() => { useStore.setState(initial); clearNotifications(); });
const report = () => {
  const state = useStore.getState();
  return buildDailyReport({ ...state, date: "2026-11-30", resourceId: "r", resourceName: "担当" });
};
const assertDisplays = (done: number) => {
  const state = useStore.getState();
  assert.equal(state.tasks[0].quantityDone ?? 0, done); // WBS
  assert.equal(quantityDoneForDate(state.tasks[0], "2026-11-30", state.taskStatusLogs), done); // Today
  assert.ok(report().includes(`${done} / ${state.tasks[0].quantityTotal} ${state.tasks[0].quantityUnit || "件"}`));
};

test("導出規則: 順序・キャッシュによらず最新日の記録を使い、過去修正では変えない", () => {
  const history = logs().reverse();
  const stale = { ...task(), quantityDone: 999 };
  assert.equal(synchronizeQuantityDone([stale], history)[0].quantityDone, 24);
  history[1].quantityDone = 10;
  assert.equal(synchronizeQuantityDone([stale], history)[0].quantityDone, 24);
  history[0].quantityDone = 30;
  assert.equal(synchronizeQuantityDone([stale], history)[0].quantityDone, 30);
  assert.equal(stale.quantityDone, 999);
});
test("導出規則: 記録なしは項目を削除して0件表示。時刻やタスクの古い値を参照しない", () => {
  const result = synchronizeQuantityDone([task()], []);
  assert.equal(Object.hasOwn(result[0], "quantityDone"), false);
  assert.equal(quantityDoneForDate(task(), "2026-11-30", []), 0);
  assert.strictEqual(synchronizeQuantityDone(result, []), result);
});
test("過去日の修正では時間の入力も無視し現在の累計・残り・進捗・状態を保つ", async () => {
  const before = task();
  assert.deepEqual(quantityProgressUpdates(before, 10, "2026-11-29", logs()), { quantityDone: 10, asOfDate: "2026-11-29" });
  useStore.getState().updateTask("a", { quantityDone: 10, remainingDuration: 999, progress: 99, asOfDate: "2026-11-29" });
  assert.deepEqual(useStore.getState().tasks[0], before);
  assert.deepEqual(useStore.getState().taskStatusLogs[0], { ...logs()[0], quantityDone: 10 });
  assertDisplays(24);
  await Promise.resolve(); endUndoGroup();
  useStore.getState().undo();
  assert.deepEqual(useStore.getState().taskStatusLogs, logs());
});
test("後日より大きい累計は受け付けて日付つきで知らせ、黙って丸めない", () => {
  useStore.getState().updateTask("a", { quantityDone: 30, asOfDate: "2026-11-29" });
  assert.equal(useStore.getState().taskStatusLogs[0].quantityDone, 30);
  assert.equal(useStore.getState().tasks[0].quantityDone, 24);
  assert.equal(laterQuantityConflict("a", "2026-11-29", 30, logs())?.date, "2026-11-30");
  assert.ok(getNotifications().some(item => item.message.includes("あとの日（11月30日）の件数より多くなっています")));
});
test("最新日の件数は総実績で残りを導く。呼び出し元の誤った残りを使わない", () => {
  useStore.getState().updateTask("a", { quantityDone: 30, remainingDuration: 8, asOfDate: "2026-11-30" });
  const state = useStore.getState();
  assert.equal(state.tasks[0].remainingDuration, 4);
  assert.equal(state.tasks[0].progress, 50);
  assert.equal(state.tasks[0].status, "in_progress");
  assert.equal(state.taskStatusLogs[1].remainingDuration, 4);
  assertDisplays(30);
});
test("量の削除は件数記録だけを消す。Undoは時間記録を含め丸ごと復元し、再登録は0件", async () => {
  const before = structuredClone({ tasks: useStore.getState().tasks, taskStatusLogs: useStore.getState().taskStatusLogs });
  await useStore.getState().applyWbsUpdates([{ taskId: "a", updates: parseQuantityInput("")! }]);
  assert.equal(Object.hasOwn(useStore.getState().tasks[0], "quantityDone"), false);
  assert.deepEqual(useStore.getState().taskStatusLogs, logs().map(({ quantityDone, ...log }) => log));
  useStore.getState().undo();
  assert.deepEqual(useStore.getState().tasks, before.tasks);
  assert.deepEqual(useStore.getState().taskStatusLogs, before.taskStatusLogs);
  useStore.getState().redo();
  await useStore.getState().applyWbsUpdates([{ taskId: "a", updates: parseQuantityInput("120テスト項目")! }]);
  assertDisplays(0);
  assert.equal(Object.hasOwn(useStore.getState().tasks[0], "quantityDone"), false);
  assert.deepEqual(useStore.getState().taskStatusLogs, logs().map(({ quantityDone, ...log }) => log));
});
test("全体だけの変更と単位変更では件数記録を保持し、単位変更を知らせる", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date(2026, 11, 1, 12) });
  await useStore.getState().applyWbsUpdates([{ taskId: "a", updates: { name: "QAC変更", ...parseQuantityInput("120項目") } }]);
  assert.deepEqual(useStore.getState().taskStatusLogs.slice(0, 2), logs());
  const todayLog = useStore.getState().taskStatusLogs[2];
  assert.deepEqual(todayLog, { id: todayLog.id, taskId: "a", date: "2026-12-01", progress: 20, remainingDuration: 16 });
  assert.equal(useStore.getState().tasks[0].quantityDone, 24);
  assert.ok(getNotifications().some(item => item.message === "単位を変えました。終わった件数（24）はそのまま引き継ぎます。"));
});
test("状態ログの省略項目削除をnullで運び、行・進捗・残りを保持してマージする", async () => {
  const state = useStore.getState();
  const before = { tasks: structuredClone(state.tasks), taskStatusLogs: structuredClone(state.taskStatusLogs) };
  await state.applyWbsUpdates([{ taskId: "a", updates: parseQuantityInput("")! }]);
  const after = { tasks: useStore.getState().tasks, taskStatusLogs: useStore.getState().taskStatusLogs };
  let seq = 0;
  const operations = diffProjectData({ projectId: "p", actorId: "u", deviceId: "d", revision: {}, nextSequence: () => ++seq }, before, after);
  const statusOperations = operations.filter(op => op.entityType === "taskStatusLog");
  assert.equal(statusOperations.length, 2);
  assert.deepEqual(statusOperations.map(op => op.changes), [{ quantityDone: null }, { quantityDone: null }]);
  const merged = applyProjectOperations(before, JSON.parse(JSON.stringify(operations)));
  assert.deepEqual(merged.data.taskStatusLogs, after.taskStatusLogs);
  assert.deepEqual(merged.data.tasks, after.tasks);
});
test("共同編集で状態ログだけが変更されても最新累計を導き、削除後は0件にする", () => {
  const context = { actorId: "other", deviceId: "other", deviceSequence: 1, revision: {},
    scope: { kind: "project" as const, projectId: useStore.getState().currentProjectId! } };
  useStore.getState().applyRemoteOperations([createUpdateOperation(context, "taskStatusLog", "t", { quantityDone: 24 }, { quantityDone: 36 })]);
  assertDisplays(36);
  // 同じ送信元の後続操作として削除する。
  useStore.getState().applyRemoteOperations([
    createUpdateOperation({ ...context, deviceSequence: 2, revision: { other: 1 } }, "taskStatusLog", "t", { quantityDone: 36 }, {}),
    createUpdateOperation({ ...context, deviceSequence: 3, revision: { other: 2 } }, "taskStatusLog", "y", { quantityDone: 12 }, {}),
  ]);
  assertDisplays(0);
});
test("版復元で不一致のタスクキャッシュを最新ログから修復する", () => {
  const data = { tasks: [{ ...task(), quantityDone: 999 }], taskStatusLogs: logs() };
  useStore.setState({ versions: [{ id: "v", timestamp: "2026-11-30T00:00:00Z", author: "test", message: "test", data }] });
  useStore.getState().restoreVersion("v");
  assert.equal(useStore.getState().tasks[0].quantityDone, 24);
});

for (const route of ["import", "wbs"] as const) test(`${route}: 日次ログの無い実績4時間を件数ペースに使う`, async () => {
  if (route === "import") {
    const parsed = parseTaskImportTsv("タスク名\t見積\t実績\t量\nQAC\t16\t4\t60件");
    await useStore.getState().importTaskRows(parsed.rows, "replace");
  } else {
    useStore.setState({ tasks: [{ ...task(), actualDuration: 0 }], dailyLogs: [], taskStatusLogs: [] });
    await useStore.getState().applyWbsUpdates([{ taskId: "a", updates: { actualDuration: 4 } }]);
  }
  const current = useStore.getState().tasks[0];
  assert.equal(current.actualDuration, 4);
  assert.equal(useStore.getState().dailyLogs.length, 0);
  useStore.getState().updateTask(current.id, { quantityDone: 30, asOfDate: "2026-11-30" });
  assert.equal(useStore.getState().tasks[0].remainingDuration, 4);
});

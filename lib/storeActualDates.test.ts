import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { endUndoGroup, useStore } from "./store.ts";
import { getWbsClearUpdates } from "./wbsClipboard.ts";
import { diffProjectData, applyProjectOperations } from "./collaboration/shared-change.ts";
import type { Task } from "./types.ts";

const initial = useStore.getState();
const task = (updates: Partial<Task> = {}): Task => ({ id: "a", name: "作業", duration: 8, type: "regular", predecessors: [],
  status: "done", progress: 100, remainingDuration: 0, actualStartDate: "2026-12-01", actualEndDate: "2026-12-03", ...updates });
let sequence = 0;
beforeEach(() => useStore.setState({ ...initial, currentProjectId: `actual-${++sequence}`, tasks: [task()],
  dailyLogs: [], taskStatusLogs: [], feverHistory: [], isLoading: false, saveData: async () => {}, projectStartDate: new Date(2026, 11, 1) }));
afterEach(() => useStore.setState(initial));
const current = () => useStore.getState().tasks[0];

test("実績日付だけの編集は工数・進捗・状態・状態ログ・日程を変えない", async () => {
  let schedules = 0;
  useStore.setState({ tasks: [task({ quantityTotal: 60, quantityDone: 20 })], recalculateSchedule: () => { schedules++; } });
  const before = current();
  const logs = useStore.getState().taskStatusLogs;
  await useStore.getState().applyWbsUpdates([{ taskId: "a", updates: { actualEndDate: "2026-12-04" } }]);
  assert.deepEqual(current(), { ...before, actualEndDate: "2026-12-04" });
  assert.equal(useStore.getState().taskStatusLogs, logs);
  assert.equal(schedules, 0);
});
test("Deleteは上書きを消しUndoで戻せる", () => {
  useStore.getState().updateTask("a", getWbsClearUpdates(["actualStartDate", "actualEndDate"], current()));
  assert.equal(Object.hasOwn(current(), "actualStartDate"), false);
  assert.equal(Object.hasOwn(current(), "actualEndDate"), false);
  endUndoGroup();
  useStore.getState().undo();
  assert.equal(current().actualEndDate, "2026-12-03");
});
test("不正日付・開始終了の逆転・非doneの終了・親の入力を拒否する", () => {
  const before = current();
  for (const updates of [{ actualStartDate: "2026-12-04" }, { actualEndDate: "2026-11-30" }, { actualEndDate: "2026-02-30" }]) {
    useStore.getState().updateTask("a", updates); assert.deepEqual(current(), before);
  }
  useStore.setState({ tasks: [task({ status: "in_progress", actualEndDate: undefined })] });
  useStore.getState().updateTask("a", { actualEndDate: "2026-12-02" });
  assert.equal(current().actualEndDate, undefined);
  useStore.setState({ tasks: [task(), task({ id: "b", parentId: "a" })] });
  useStore.getState().updateTask("a", { actualStartDate: "2026-11-30" });
  assert.equal(current().actualStartDate, "2026-12-01");
});
for (const path of ["status", "progress", "remaining", "wbs", "statusLog", "daily", "addDaily", "updateDaily", "removeDaily"] as const) {
  test(`完了取り消しで上書きを消す: ${path}`, async () => {
    const store = useStore.getState();
    if (path === "status") store.updateTask("a", { status: "in_progress" });
    if (path === "progress") store.updateTask("a", { progress: 50 });
    if (path === "remaining") store.updateTask("a", { remainingDuration: 4 });
    if (path === "wbs") await store.applyWbsUpdates([{ taskId: "a", updates: { status: "todo" } }]);
    if (path === "statusLog") store.updateTaskStatusLog("a", "2026-12-02", 50, 4);
    if (["daily", "addDaily", "updateDaily", "removeDaily"].includes(path)) {
      useStore.setState({ dailyLogs: [{ id: "log", taskId: "a", date: "2026-12-02", hours: 8 }] });
      if (path === "daily") store.updateDailyLog("a", "2026-12-02", 2, undefined);
      if (path === "addDaily") { useStore.setState({ dailyLogs: [] }); store.addDailyLog("a", "2026-12-02", 2, 0); }
      if (path === "updateDaily") store.updateDailyLogById("log", 2, 0);
      if (path === "removeDaily") store.removeDailyLogById("log");
    }
    assert.notEqual(current().status, "done");
    assert.equal(Object.hasOwn(current(), "actualEndDate"), false);
    store.updateTask("a", { status: "done" });
    assert.equal(current().actualEndDate, undefined);
  });
}
test("件数管理の明示的な再開でも上書きを消す", () => {
  useStore.setState({ tasks: [task({ quantityTotal: 60, quantityDone: 20 })] });
  useStore.getState().updateTask("a", { status: "in_progress" });
  assert.equal(current().actualEndDate, undefined);
});
test("EVは実績終了日から100%、その前はログによる式、ACは維持", () => {
  useStore.setState({ dailyLogs: [{ id: "w", taskId: "a", date: "2026-12-01", hours: 2 }],
    taskStatusLogs: [{ id: "s", taskId: "a", date: "2026-12-01", progress: 25, remainingDuration: 6 }] });
  const store = useStore.getState();
  store.recordFeverSnapshot(true, "2026-12-02"); store.recordFeverSnapshot(true, "2026-12-03");
  assert.deepEqual(useStore.getState().feverHistory.map(h => [h.ev, h.ac]), [[2, 2], [8, 2]]);
});
for (const earlier of [true, false]) {
  test(`実績終了日を${earlier ? "前" : "後ろ"}へ動かすと区間内の既存EVだけが${earlier ? "増える" : "減る"}`, () => {
    const history = ["2026-12-01", "2026-12-02", "2026-12-04", "2026-12-05", "2026-12-06"].map((date, index) => ({
      date, ev: earlier ? 2 : 8, pv: 10 + index, ac: 20 + index,
      ccProgress: 30 + index, bufferConsumption: 40 + index,
    }));
    const beforeTask = task({ actualEndDate: earlier ? "2026-12-05" : "2026-12-02" });
    useStore.setState({ currentProjectId: `ev-${++sequence}`, tasks: [beforeTask], feverHistory: history,
      dailyLogs: [{ id: "w", taskId: "a", date: "2026-12-01", hours: 2 }],
      taskStatusLogs: [{ id: "s", taskId: "a", date: "2026-12-01", progress: 25, remainingDuration: 6 }] });
    endUndoGroup();
    useStore.getState().updateTask("a", { actualEndDate: earlier ? "2026-12-02" : "2026-12-05" });
    const after = useStore.getState().feverHistory;
    assert.deepEqual(after, history.map(snapshot => snapshot.date >= "2026-12-02" && snapshot.date < "2026-12-05"
      ? { ...snapshot, ev: earlier ? 8 : 2 } : snapshot));
    assert.equal(after.length, history.length);
    for (const index of [0, 3, 4]) assert.equal(after[index], history[index]);
    // 欠けた12/03は作らず、Undo/RedoもタスクとEVを一手で戻す。
    useStore.getState().undo();
    assert.deepEqual(current(), beforeTask);
    assert.deepEqual(useStore.getState().feverHistory, history);
    useStore.getState().redo();
    assert.deepEqual(useStore.getState().feverHistory, after);
  });
}
test("実績終了の上書き解除では復帰後の自動日付までのEVを更新する", () => {
  useStore.setState({ tasks: [task({ actualEndDate: "2026-12-02" })],
    dailyLogs: [{ id: "w", taskId: "a", date: "2026-12-01", hours: 2 }],
    taskStatusLogs: [
      { id: "s", taskId: "a", date: "2026-12-01", progress: 25, remainingDuration: 6 },
      { id: "done", taskId: "a", date: "2026-12-05", progress: 100, remainingDuration: 0 },
    ], feverHistory: [{ date: "2026-12-03", ev: 8, pv: 3, ac: 4, ccProgress: 5, bufferConsumption: 6 }] });
  useStore.getState().updateTask("a", { actualEndDate: undefined });
  assert.deepEqual(useStore.getState().feverHistory, [
    { date: "2026-12-03", ev: 2, pv: 3, ac: 4, ccProgress: 5, bufferConsumption: 6 },
  ]);
});
test("変更前後の終了日の片方が無い場合と開始日だけの編集では履歴を変えない", () => {
  const history = [{ date: "2026-12-02", ev: 3, pv: 4, ac: 5, ccProgress: 6, bufferConsumption: 7 }];
  useStore.setState({ feverHistory: history });
  useStore.getState().updateTask("a", { actualStartDate: "2026-11-30" });
  assert.equal(useStore.getState().feverHistory, history);
  useStore.getState().updateTask("a", { actualEndDate: undefined });
  assert.equal(useStore.getState().feverHistory, history);
  useStore.getState().updateTask("a", { actualEndDate: "2026-12-04" });
  assert.equal(useStore.getState().feverHistory, history);
});
test("日付を持たない旧doneは従来どおり100%EV", () => {
  useStore.setState({ tasks: [task({ actualStartDate: undefined, actualEndDate: undefined })] });
  useStore.getState().recordFeverSnapshot(true, "2026-12-01");
  assert.equal(useStore.getState().feverHistory[0].ev, 8);
});
test("共同編集の削除をnullで伝え受信側も項目を削除する", () => {
  const before = { tasks: [task()] };
  const after = { tasks: [task({ actualStartDate: undefined, actualEndDate: undefined })] };
  let seq = 0;
  const operations = diffProjectData({ actorId: "u", deviceId: "d", projectId: "p", revision: {}, nextSequence: () => ++seq }, before, after);
  assert.equal(operations[0].changes.actualStartDate, null);
  assert.equal(operations[0].changes.actualEndDate, null);
  const merged = applyProjectOperations(before, operations).data.tasks;
  assert.ok(Array.isArray(merged));
  assert.equal(Object.hasOwn(merged[0], "actualEndDate"), false);
});

for (const updates of [
  { progress: 100, actualEndDate: "2026-12-03" },
  { status: "done" as const, actualEndDate: "2026-12-03" },
  { name: "コピー元", duration: 8, actualDuration: 8, remainingDuration: 0, progress: 100,
    status: "done" as const, actualStartDate: "2026-12-01", actualEndDate: "2026-12-03" },
]) test(`未完了行へのWBS貼り付けで実績終了日を保存する: ${Object.keys(updates).join(",")}`, async () => {
  useStore.setState({ tasks: [task({ status: "todo", progress: 0, remainingDuration: 8, actualEndDate: undefined })] });
  await useStore.getState().applyWbsUpdates([{ taskId: "a", updates }]);
  assert.equal(current().status, "done");
  assert.equal(current().actualEndDate, "2026-12-03");
});
for (const dates of [
  { actualStartDate: "2026-02-30" }, { actualEndDate: "不正" },
  { actualEndDate: "2026-11-30" }, { actualStartDate: "2026-12-04" },
]) test(`不正な実績日付だけを落とし見積・担当を保存する: ${JSON.stringify(dates)}`, async () => {
  await useStore.getState().applyWbsUpdates([{ taskId: "a", updates: { ...dates, name: "変更", duration: 16, progress: 100, resourceId: "r" } }]);
  assert.equal(current().name, "変更");
  assert.equal(current().duration, 16);
  assert.equal(current().resourceId, "r");
  assert.equal(current().actualStartDate, "2026-12-01");
  assert.equal(current().actualEndDate, "2026-12-03");
});
test("未完了への更新では実績終了だけを落として他の列を保存する", async () => {
  await useStore.getState().applyWbsUpdates([{ taskId: "a", updates: { status: "todo", progress: 0,
    actualEndDate: "2026-12-04", name: "未着手行", resourceId: "r" } }]);
  assert.equal(current().status, "todo");
  assert.equal(current().actualEndDate, undefined);
  assert.equal(current().name, "未着手行");
  assert.equal(current().resourceId, "r");
});
test("非通常タスク・親への実績日付を落として他の列を適用する", () => {
  useStore.setState({ tasks: [task(), task({ id: "b", parentId: "a" })] });
  useStore.getState().updateTask("a", { actualStartDate: "2026-11-30", name: "親" });
  assert.equal(current().name, "親");
  assert.equal(current().actualStartDate, "2026-12-01");
  useStore.setState({ tasks: [task({ type: "feeding_buffer" })] });
  useStore.getState().updateTask("a", { actualStartDate: "2026-11-30", name: "節目" });
  assert.equal(current().name, "節目");
  assert.equal(current().actualStartDate, "2026-12-01");
});

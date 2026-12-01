import assert from "node:assert/strict";
import { test } from "node:test";
import { getActualDates } from "./actualDates.ts";
import type { DailyLog, Task, TaskStatusLog } from "./types.ts";

const task = (updates: Partial<Task> = {}): Task => ({ id: "a", name: "作業", duration: 8,
  type: "regular", status: "done", progress: 100, predecessors: [], ...updates });
const work = (date: string, hours = 1, taskId = "a"): DailyLog => ({ id: date, taskId, date, hours });
const status = (date: string, progress = 100, remainingDuration = 0): TaskStatusLog => ({ id: date, taskId: "a", date, progress, remainingDuration });
const dates = (daily: DailyLog[] = [], logs: TaskStatusLog[] = [], updates: Partial<Task> = {}) => getActualDates(task(updates), [], daily, logs);

test("ログなしは日付なし", () => {
  assert.deepEqual(dates(), { startDate: undefined, endDate: undefined, startOverridden: false, endOverridden: false });
});
test("作業ログだけなら正の時間の最初を開始、最後の作業日を終了にする", () => {
  const result = dates([work("2026-12-03"), work("2026-12-01", 0), work("2026-12-02")]);
  assert.equal(result.startDate, "2026-12-02"); assert.equal(result.endDate, "2026-12-03");
});
test("状態ログだけでも進捗のある最初の日と連続完了の最初を導く", () => {
  const result = dates([], [status("2026-12-04"), status("2026-12-01", 0, 8), status("2026-12-03"), status("2026-12-02", 20, 6)]);
  assert.equal(result.startDate, "2026-12-02"); assert.equal(result.endDate, "2026-12-03");
});
test("開始日は作業・状態両方の最小を使い別タスクのログは除く", () => {
  assert.equal(dates([work("2026-12-03"), work("2026-11-01", 2, "other")], [status("2026-12-02", 20, 6)]).startDate, "2026-12-02");
});
test("完了→取り消し→再完了は最後の連続完了の開始日", () => {
  const logs = [status("2026-12-01"), status("2026-12-02", 50, 4), status("2026-12-04"), status("2026-12-05")];
  assert.equal(dates([], logs).endDate, "2026-12-04");
  assert.equal(dates([work("2026-12-03")], logs.slice(0, 2)).endDate, undefined);
});
test("progress100だけでは完了ログにならない", () => {
  assert.equal(dates([], [status("2026-12-02", 100, 1)]).endDate, undefined);
});
test("手入力を優先し印を返す", () => {
  assert.deepEqual(dates([work("2026-12-02")], [], { actualStartDate: "2026-12-01", actualEndDate: "2026-12-03" }), {
    startDate: "2026-12-01", endDate: "2026-12-03", startOverridden: true, endOverridden: true });
});
test("done以外は終了の上書き値があっても終了日なし", () => {
  for (const state of ["todo", "in_progress", "on_hold"] as const) {
    const result = dates([work("2026-12-02")], [], { status: state, actualEndDate: "2026-12-03" });
    assert.equal(result.endDate, undefined); assert.equal(result.endOverridden, false);
  }
});
test("親は葉の有効日付を集約し親の上書きを無視する", () => {
  const parent = task({ id: "p", actualStartDate: "2000-01-01", actualEndDate: "2099-01-01" });
  const tasks = [parent, task({ id: "middle", parentId: "p" }), task({ parentId: "middle", actualStartDate: "2026-12-02", actualEndDate: "2026-12-04" }),
    task({ id: "b", parentId: "p", actualStartDate: "2026-12-01", actualEndDate: "2026-12-05" })];
  assert.deepEqual(getActualDates(parent, tasks, [], []), { startDate: "2026-12-01", endDate: "2026-12-05", startOverridden: false, endOverridden: false });
  tasks[3] = { ...tasks[3], status: "in_progress" };
  assert.equal(getActualDates(parent, tasks, [], []).endDate, undefined);
  tasks[3] = { ...tasks[3], status: "done", actualEndDate: undefined };
  assert.equal(getActualDates(parent, tasks, [], []).endDate, undefined);
});
test("バッファは上書き・ログがあっても日付を持たない", () => {
  for (const type of ["project_buffer", "feeding_buffer"] as const) {
    assert.deepEqual(dates([work("2026-12-01")], [], { type, actualEndDate: "2026-12-02" }), { startOverridden: false, endOverridden: false });
  }
});

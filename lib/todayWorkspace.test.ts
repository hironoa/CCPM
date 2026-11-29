import assert from "node:assert/strict";
import test from "node:test";
import type { DailyLog, Task } from "./types.ts";
import { nextPlannedInputTask, initialOpenTaskId, missingInputTasks, hasTodayInput, selectTodayWorkspaceTasks, todayInputStatus } from "./todayTasks.ts";

const date = "2026-11-29";
const task = (id: string, updates: Partial<Task> = {}): Task => ({
  id, name: id, type: "regular", status: "todo", progress: 0, duration: 8,
  resourceId: "r", predecessors: [], ...updates,
});
const log = (taskId: string, updates: Partial<DailyLog> = {}): DailyLog => ({
  id: taskId, taskId, resourceId: "r", date, hours: 2, ...updates,
});

for (const status of ["done", "on_hold", "todo", "in_progress"] as const) {
  test(`固定は ${status} でも先頭の進行中へ替わらず、候補と保留一覧に重複しない`, () => {
    const pinned = task("pinned", { status });
    const tasks = [task("first", { status: "in_progress" }), pinned, task("last")];
    const result = selectTodayWorkspaceTasks(tasks, "r", pinned.id);
    assert.equal(result.current, pinned);
    assert.deepEqual(result.next.map(task => task.id), ["first", "last"]);
    assert.equal(result.blocked.some(task => task.id === pinned.id), false);
    assert.deepEqual(tasks.map(task => task.id), ["first", "pinned", "last"]);
  });
}

for (const [name, tasks] of [
  ["削除", [task("first")]],
  ["担当替え", [task("first"), task("pinned", { resourceId: "other" })]],
  ["親へ変更", [task("first"), task("pinned"), task("child", { parentId: "pinned" })]],
  ["バッファへ変更", [task("first"), task("pinned", { type: "feeding_buffer" })]],
] as const) {
  test(`${name}で固定が対象外になれば先頭へ戻る`, () => {
    assert.equal(selectTodayWorkspaceTasks([...tasks], "r", "pinned").current?.id, "first");
  });
}

test("初期表示・日付変更の空の固定は先頭を選び、次がなければ空になる", () => {
  assert.equal(selectTodayWorkspaceTasks([task("first")], "r", null).current?.id, "first");
  const result = selectTodayWorkspaceTasks([task("done", { status: "done" })], "r", null);
  assert.equal(result.current, undefined);
  assert.deepEqual(result.next, []);
});

test("一覧から完了作業を固定でき、次へでは残った先頭を選べる", () => {
  const tasks = [task("done", { status: "done" }), task("first"), task("second")];
  const result = selectTodayWorkspaceTasks(tasks, "r", "done");
  assert.equal(result.current?.id, "done");
  assert.equal(selectTodayWorkspaceTasks(tasks, "r", result.next[0].id).current?.id, "first");
});

test("入力済みは作業・日付・担当が一致するログだけで判定する", () => {
  const logs = [log("a"), log("b", { resourceId: "other" }), log("c", { date: "2026-11-28" })];
  assert.equal(hasTodayInput("a", "r", date, logs), true);
  for (const id of ["b", "c", "missing"]) assert.equal(hasTodayInput(id, "r", date, logs), false);
});

test("入力状況は自分の進行中と当日完了だけを数え、親・他人・保留・未着手・別日完了は除く", () => {
  const tasks = [task("A", { status: "in_progress" }), task("B", { status: "done" }),
    task("todo"), task("hold", { status: "on_hold" }), task("old", { status: "done" }),
    task("other", { status: "in_progress", resourceId: "other" }),
    task("parent", { status: "in_progress" }), task("child", { parentId: "parent" })];
  const statuses = [{ id: "s", taskId: "B", date, progress: 100, remainingDuration: 0 }];
  assert.equal(todayInputStatus(tasks, "r", date, [], statuses), "かけた時間がまだの作業が 2 件あります：A、B");
  assert.equal(todayInputStatus(tasks, "r", date, [log("A")], statuses), "かけた時間がまだの作業が 1 件あります：B");
  assert.equal(todayInputStatus(tasks, "r", date, [log("A"), log("B")], statuses), "きょうの入力はそろっています。「③ あしたの予定と日報」で日報をコピーできます。");
});

test("対象が0件なら入力状況は表示しない", () => {
  assert.equal(todayInputStatus([task("todo"), task("done", { status: "done" })], "r", date, [], []), "");
});

test("他人や前日のログでは入力がそろわず、実績のある完了作業も対象になる", () => {
  const tasks = [task("A", { status: "in_progress" }), task("B", { status: "done" })];
  const logs = [log("A", { resourceId: "other" }), log("A", { date: "2026-11-28" }), log("B")];
  assert.equal(todayInputStatus(tasks, "r", date, logs, []), "かけた時間がまだの作業が 1 件あります：A");
  assert.equal(todayInputStatus(tasks, "r", date, [], []), "かけた時間がまだの作業が 1 件あります：A");
});

test("次の入力は現在位置より後ろの入力済みを飛ばす", () => {
  const planned = [task("a"), task("b"), task("c")];
  assert.equal(nextPlannedInputTask(planned, "a", "r", date, [log("b")]), planned[2]);
  assert.deepEqual(planned.map(task => task.id), ["a", "b", "c"]);
});

test("次の入力は別の人・別の日の実績を入力済み扱いにしない", () => {
  const planned = [task("a"), task("b")];
  assert.equal(nextPlannedInputTask(planned, "a", "r", date, [log("b", { resourceId: "other" })]), planned[1]);
  assert.equal(nextPlannedInputTask(planned, "a", "r", date, [log("b", { date: "2026-11-28" })]), planned[1]);
});

test("次の入力は全部入力済みなら undefined", () => {
  assert.equal(nextPlannedInputTask([task("a"), task("b")], "a", "r", date, [log("a"), log("b")]), undefined);
});

test("次の入力は最後から先頭へ戻らず、時間なしで押し続けても止まる", () => {
  const planned = [task("a"), task("b")];
  const next = nextPlannedInputTask(planned, "a", "r", date, []);
  assert.equal(next?.id, "b");
  assert.equal(nextPlannedInputTask(planned, next!.id, "r", date, []), undefined);
});

test("次の入力は現在の作業が予定になければ undefined", () => {
  assert.equal(nextPlannedInputTask([task("a")], "missing", "r", date, []), undefined);
  assert.equal(nextPlannedInputTask([], "a", "r", date, []), undefined);
});

test("初期表示は予定の中の未入力の先頭を選ぶ", () => {
  assert.equal(initialOpenTaskId([task("a"), task("b"), task("c")], [task("other")], "r", date, [log("a")]), "b");
});

test("初期表示は全部入力済みなら予定の先頭を選ぶ", () => {
  assert.equal(initialOpenTaskId([task("a"), task("b")], [task("other")], "r", date, [log("a"), log("b")]), "a");
});

test("初期表示は予定が空ならほかの担当作業の先頭を選ぶ", () => {
  assert.equal(initialOpenTaskId([], [task("other"), task("last")], "r", date, []), "other");
});

test("初期表示は何もなければ null", () => {
  assert.equal(initialOpenTaskId([], [], "r", date, []), null);
});

test("時間がまだの作業は自分の末端の進行中と選択日完了から順に返す", () => {
  const tasks = [task("A", { status: "in_progress" }), task("B", { status: "done" }),
    task("todo"), task("hold", { status: "on_hold" }), task("old", { status: "done" }),
    task("other", { status: "in_progress", resourceId: "other" }),
    task("parent", { status: "in_progress" }), task("child", { parentId: "parent" })];
  const statuses = [{ id: "s", taskId: "B", date, progress: 100, remainingDuration: 0 }];
  assert.deepEqual(missingInputTasks(tasks, "r", date, [], statuses).map(task => task.id), ["A", "B"]);
  assert.deepEqual(missingInputTasks(tasks, "r", date, [log("A")], statuses).map(task => task.id), ["B"]);
  assert.deepEqual(missingInputTasks(tasks, "r", date, [log("A"), log("B")], statuses), []);
});

test("時間がまだの作業は別の日・別の人の入力では消えず、対象なしは空", () => {
  const tasks = [task("A", { status: "in_progress" }), task("B", { status: "done" })];
  const logs = [log("A", { resourceId: "other" }), log("A", { date: "2026-11-28" }), log("B")];
  assert.deepEqual(missingInputTasks(tasks, "r", date, logs, []).map(task => task.id), ["A"]);
  assert.deepEqual(missingInputTasks([task("todo")], "r", date, [], []), []);
});

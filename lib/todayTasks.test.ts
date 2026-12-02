import assert from "node:assert/strict";
import test from "node:test";
import type { Task } from "./types.ts";
import { taskGoal, initialTodayScene, hasNewerStatusLog, ownLeafTasks, progressMessage, remainingForDate, selectCompletedTodayTasks, selectTodayTasks } from "./todayTasks.ts";
import { resolveDurationDraft } from "./durationInput.ts";

const task = (id: string, updates: Partial<Task> = {}): Task => ({
  id, name: id, type: "regular", status: "todo", progress: 0, duration: 16,
  resourceId: "r", predecessors: [], ...updates,
});

test("進行中が先、未着手は開始日が早い順で、日付なしは最後", () => {
  const tasks = [task("later", { startDate: new Date(2026, 10, 30) }), task("none"),
    task("earlier", { earlyStart: new Date(2026, 10, 27) }), task("doing", { status: "in_progress" })];
  assert.deepEqual(selectTodayTasks(tasks, "r").active.map(task => task.id), ["doing", "earlier", "later", "none"]);
  assert.deepEqual(tasks.map(task => task.id), ["later", "none", "earlier", "doing"]);
});
test("保留は別区画、完了・親・両バッファ・他人は対象外", () => {
  const tasks = [task("todo"), task("hold", { status: "on_hold" }), task("done", { status: "done" }),
    task("parent"), task("child", { parentId: "parent" }), task("pb", { type: "project_buffer" }),
    task("fb", { type: "feeding_buffer" }), task("other", { resourceId: "other" })];
  const result = selectTodayTasks(tasks, "r");
  assert.deepEqual(result.active.map(task => task.id), ["todo", "child"]);
  assert.deepEqual(result.blocked.map(task => task.id), ["hold"]);
  assert.deepEqual(ownLeafTasks(tasks, "r").map(task => task.id), ["todo", "hold", "done", "child"]);
});
test("論理・資源の先行が未完了または不明なら前の作業待ち", () => {
  const tasks = [task("done", { status: "done" }), task("todo"),
    task("ready", { predecessors: ["done"] }), task("waiting", { predecessors: ["todo"] }),
    task("resource", { resourcePredecessors: ["todo"] }), task("missing", { predecessors: ["missing-id"] })];
  assert.deepEqual(selectTodayTasks(tasks, "r").waitingTaskIds, ["waiting", "resource", "missing"]);
});
test("対象担当者がいない場合は空", () => {
  assert.deepEqual(selectTodayTasks([task("a")], "unknown"), { active: [], blocked: [], waitingTaskIds: [] });
});
test("指定日までの残りはタイムシートと同じ計算で、未来の状態ログを使わない", () => {
  const logs = [{ id: "a", taskId: "t", date: "2026-11-29", hours: 3 }, { id: "b", taskId: "t", date: "2026-11-30", hours: 4 }];
  const statuses = [{ id: "s", taskId: "t", date: "2026-11-29", progress: 25, remainingDuration: 10 }];
  assert.equal(remainingForDate(task("t"), "2026-11-28", logs, statuses), 16);
  assert.equal(remainingForDate(task("t"), "2026-11-29", logs, statuses), 10);
  assert.equal(remainingForDate(task("t"), "2026-11-30", logs, statuses), 6);
  assert.equal(remainingForDate(task("t"), "2026-11-30", logs, []), 9);
});
test("残りと全実績が見積もり以内なら残り日数を返す", () => {
  assert.equal(progressMessage(16, 4, 12, 6), "予定どおりです。あと約2日で終わる見込みです。");
  assert.equal(progressMessage(16, 0, 3, 6), "予定どおりです。あと約0.5日で終わる見込みです。");
});
test("見積もり超過は責めずに差の時間を返す", () => {
  assert.equal(progressMessage(16, 8, 12, 6), "見積もりより約4時間多くかかる見込みです。");
});
test("時間の下書きは無編集・同値・Escape相当では更新せず、不正値を拒否する", () => {
  assert.deepEqual(resolveDurationDraft("", 0, 8, { allowZero: true, edited: false }), { kind: "unchanged" });
  assert.deepEqual(resolveDurationDraft("1d", 8, 8, { allowZero: true, edited: true }), { kind: "unchanged" });
  assert.deepEqual(resolveDurationDraft("99", 8, 8, { allowZero: true, edited: false }), { kind: "unchanged" });
  assert.deepEqual(resolveDurationDraft("不明", 8, 8, { allowZero: true, edited: true }), { kind: "invalid" });
});
for (const [input, value] of [["8", 8], ["8h", 8], ["2d", 16], ["0.5人日", 4], ["半日", 4], ["0", 0]] as const) {
  test(`残りの確定は ${input} を ${value}時間へ変換する`, () => {
    assert.deepEqual(resolveDurationDraft(input, 30, 8, { allowZero: true, edited: true }), { kind: "update", value });
  });
}

test("進行中→着手できる未着手→待ちの未着手の順で各区分は開始日順", () => {
  const tasks = [
    task("waiting-later", { predecessors: ["previous"], startDate: new Date(2026, 10, 27) }),
    task("ready-later", { startDate: new Date(2026, 11, 2) }),
    task("waiting-earlier", { resourcePredecessors: ["previous"], startDate: new Date(2026, 10, 26) }),
    task("ready-earlier", { startDate: new Date(2026, 11, 1) }),
    task("doing", { status: "in_progress", predecessors: ["previous"] }),
    task("previous", { resourceId: "other" }),
  ];
  assert.deepEqual(selectTodayTasks(tasks, "r").active.map(task => task.id),
    ["doing", "ready-earlier", "ready-later", "waiting-earlier", "waiting-later"]);
});
test("全部が先行待ちなら待ちの未着手が開始日の早い順で先頭になる", () => {
  const tasks = [task("later", { predecessors: ["missing"], startDate: new Date(2026, 11, 2) }),
    task("earlier", { predecessors: ["missing"], startDate: new Date(2026, 11, 1) })];
  const result = selectTodayTasks(tasks, "r");
  assert.deepEqual(result.active.map(task => task.id), ["earlier", "later"]);
  assert.ok(result.waitingTaskIds.includes(result.active[0].id));
});
test("先行が完了すれば未着手は待ちの区分から着手できる区分へ移る", () => {
  const tasks = [task("waiting", { predecessors: ["previous"], startDate: new Date(2026, 10, 26) }),
    task("ready", { startDate: new Date(2026, 11, 1) }), task("previous", { resourceId: "other" })];
  assert.equal(selectTodayTasks(tasks, "r").active[0].id, "ready");
  const result = selectTodayTasks(tasks.map(item => item.id === "previous" ? { ...item, status: "done" } : item), "r");
  assert.equal(result.active[0].id, "waiting");
  assert.deepEqual(result.waitingTaskIds, []);
});

test("選択日に完了した作業は完了ログの日付でこの日に終えた作業へ区分する", () => {
  const done = task("done", { status: "done", progress: 100, remainingDuration: 0 });
  const logs = [{ id: "s", taskId: "done", date: "2026-11-30", progress: 100, remainingDuration: 0 }];
  assert.deepEqual(selectCompletedTodayTasks([done], "r", "2026-11-30", [], logs), [done]);
  assert.deepEqual(selectTodayTasks([done], "r").active, []);
});
test("別の日に完了して選択日に実績のない作業はこの日に終えた作業へ入れない", () => {
  const done = task("done", { status: "done" });
  const logs = [{ id: "s", taskId: "done", date: "2026-11-29", progress: 100, remainingDuration: 0 }];
  assert.deepEqual(selectCompletedTodayTasks([done], "r", "2026-11-30", [], logs), []);
});
test("完了日が別でも選択日に実績がある完了作業は入力を補える", () => {
  const done = task("done", { status: "done" });
  const statuses = [{ id: "s", taskId: "done", date: "2026-11-29", progress: 100, remainingDuration: 0 }];
  const logs = [{ id: "l", taskId: "done", date: "2026-11-30", hours: 2, resourceId: "r" }];
  assert.deepEqual(selectCompletedTodayTasks([done], "r", "2026-11-30", logs, statuses), [done]);
});
test("当日の完了ログがあっても他人・親・バッファ・再開済みは完了区画へ入れない", () => {
  const tasks = [task("other", { status: "done", resourceId: "other" }), task("parent", { status: "done" }),
    task("child", { parentId: "parent" }), task("buffer", { status: "done", type: "feeding_buffer" }),
    task("resumed", { status: "in_progress" })];
  const statuses = tasks.map(item => ({ id: item.id, taskId: item.id, date: "2026-11-30", progress: 100, remainingDuration: 0 }));
  assert.deepEqual(selectCompletedTodayTasks(tasks, "r", "2026-11-30", [], statuses), []);
});

test("新しい状態ログは同じ作業の指定日より後だけ（当日・以前・他の作業・空はfalse）", () => {
  const log = { id: "s", taskId: "t", date: "2026-11-27", progress: 20, remainingDuration: 8 };
  assert.equal(hasNewerStatusLog("t", "2026-11-26", [log]), true);
  assert.equal(hasNewerStatusLog("t", "2026-11-27", [log]), false);
  assert.equal(hasNewerStatusLog("t", "2026-11-28", [log]), false);
  assert.equal(hasNewerStatusLog("other", "2026-11-26", [log]), false);
  assert.equal(hasNewerStatusLog("t", "2026-11-26", []), false);
});

const sceneInput = { date: "2026-11-29", today: "2026-11-29", planFixed: false, hasCandidates: true };

test("過去の日は予定の確定や候補の有無によらず② 実績を入れるで開く", () => {
  for (const planFixed of [false, true]) for (const hasCandidates of [false, true]) {
    assert.equal(initialTodayScene({ ...sceneInput, date: "2026-11-28", planFixed, hasCandidates }), "results");
  }
});
test("きょうの予定が未確定で候補があれば① 予定を決めるで開く", () => {
  assert.equal(initialTodayScene(sceneInput), "plan");
});
test("きょうの予定が確定済みなら② 実績を入れるで開く", () => {
  assert.equal(initialTodayScene({ ...sceneInput, planFixed: true }), "results");
});
test("候補がなければ予定が未確定でも② 実績を入れるで開く", () => {
  assert.equal(initialTodayScene({ ...sceneInput, hasCandidates: false }), "results");
});
test("未来の日は未確定で候補があっても② 実績を入れるで開く", () => {
  assert.equal(initialTodayScene({ ...sceneInput, date: "2026-11-30" }), "results");
});
test("最初の場面に③ あしたの予定と日報を自動で選ぶことはない", () => {
  for (const date of ["2026-11-28", "2026-11-29", "2026-11-30"]) {
    for (const planFixed of [false, true]) for (const hasCandidates of [false, true]) {
      assert.notEqual(initialTodayScene({ ...sceneInput, date, planFixed, hasCandidates }), "closing");
    }
  }
});

const goals = { "2026-11-30": { date: "2026-11-30", resourcePlans: {}, goals: {
  "r-task-a": "  単体テストまで　", "other-task-a": "レビューまで", "r-empty": "  ",
} } };

test("目標は担当者-作業のキーで読み、前後の空白を除く", () => {
  assert.equal(taskGoal(goals, "2026-11-30", "r", "task-a"), "単体テストまで");
});
test("日付・作業の目標が無いときと空白だけのときは空文字", () => {
  assert.equal(taskGoal(goals, "2026-12-01", "r", "task-a"), "");
  assert.equal(taskGoal(goals, "2026-11-30", "r", "missing"), "");
  assert.equal(taskGoal(goals, "2026-11-30", "r", "empty"), "");
});
test("別の担当者の目標は拾わない", () => {
  assert.equal(taskGoal(goals, "2026-11-30", "another", "task-a"), "");
  assert.equal(taskGoal(goals, "2026-11-30", "other", "task-a"), "レビューまで");
});

for (const [hours, dates, plan, expected, before] of [
  [[1.15, 1.15, 1.14, 1.14, 1.14, 1.14, 1.14], ["2026-11-20", "2026-11-24", "2026-11-25", "2026-11-26", "2026-11-27", "2026-11-30", "2026-12-01"], 16, 8, 9.14],
  [[0.1, 0.1, 0.1], ["2026-11-27", "2026-11-30", "2026-12-01"], 1, 0.7, 0.8],
] as const) test(`小数ログ${hours.length}件の日別残りを計画・最新の残りから正確に求める`, () => {
  const logs = hours.map((hours, index) => ({ id: String(index), taskId: "t", date: dates[index], hours }));
  for (const statuses of [[], [{ id: "s", taskId: "t", date: "2026-11-19", progress: 0, remainingDuration: plan }]]) {
    assert.equal(remainingForDate(task("t", { duration: plan }), "2026-11-30", logs, statuses), before);
    assert.equal(remainingForDate(task("t", { duration: plan }), "2026-12-01", logs, statuses), expected);
    assert.equal(remainingForDate(task("t", { duration: plan }), "2026-12-02", logs, statuses), expected);
  }
});


test("入力案内の作業名は深い親も全階層を省かない", async () => {
  const { todayInputStatus } = await import("./todayTasks.ts");
  const tasks = [task("製品"), task("画面", { parentId: "製品" }),
    task("詳細", { parentId: "画面" }), task("レビュー", { parentId: "詳細", status: "in_progress" })];
  assert.equal(todayInputStatus(tasks, "r", "2026-12-02", [], []),
    "かけた時間がまだの作業が 1 件あります：製品 › 画面 › 詳細 › レビュー");
});

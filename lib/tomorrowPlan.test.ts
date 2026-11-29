import assert from "node:assert/strict";
import test from "node:test";
import type { DailyScrumRecord, Task } from "./types.ts";
import { carryOverTasks, defaultPlanTasks, previousWorkingDate, selectTodayPlan, nextWorkingDate, selectTomorrowPlan, tomorrowPlanIds } from "./todayTasks.ts";

const date = "2026-11-20";
const planDate = "2026-11-24";
const task = (id: string, updates: Partial<Task> = {}): Task => ({
  id, name: id, type: "regular", status: "todo", progress: 0, duration: 8,
  resourceId: "r", predecessors: [], ...updates,
});
const tasks = [
  task("later", { startDate: new Date(2026, 10, 26) }),
  task("early", { startDate: new Date(2026, 10, 24) }),
  task("middle", { startDate: new Date(2026, 10, 25) }),
  task("progress", { status: "in_progress" }),
  task("done", { status: "done" }), task("hold", { status: "on_hold" }),
  task("other", { resourceId: "other" }), task("parent"), task("child", { parentId: "parent" }),
  task("buffer", { type: "feeding_buffer" }),
];
const record = (ids: string[]): DailyScrumRecord => ({
  date: planDate, resourcePlans: { r: { plannedTaskIds: ids, blockedTaskIds: [] } }, goals: {},
});
const ids = (items: Task[]) => items.map(item => item.id);

test("保存する予定は選択順によらず候補の並び順にする", () => {
  assert.deepEqual(tomorrowPlanIds(tasks.slice(0, 4), new Set(["progress", "later"]), []), ["later", "progress"]);
});

test("保存する予定の選択が空なら候補の先頭3件にする", () => {
  assert.deepEqual(tomorrowPlanIds(tasks.slice(0, 4), new Set(), []), ["later", "early", "middle"]);
});

test("保存する予定の選択が候補にないIDだけなら先頭3件にする", () => {
  assert.deepEqual(tomorrowPlanIds(tasks.slice(0, 4), new Set(["missing"]), []), ["later", "early", "middle"]);
});

test("候補2件で選択が空なら2件を保存する", () => {
  assert.deepEqual(tomorrowPlanIds(tasks.slice(0, 2), new Set(), []), ["later", "early"]);
});

for (const timezone of ["Asia/Tokyo", "America/Los_Angeles"]) {
  test(`${timezone}で次の営業日が平日・週末・祝日・月末・年末をローカル日付で越える`, () => {
    const previous = process.env.TZ;
    try {
      process.env.TZ = timezone;
      for (const [from, expected] of [
        ["2026-11-24", "2026-11-25"],
        ["2026-11-27", "2026-11-30"],
        [date, planDate],
        ["2026-11-30", "2026-12-01"],
        ["2026-12-31", "2027-01-04"],
      ]) assert.equal(nextWorkingDate(from), expected);
    } finally {
      if (previous === undefined) delete process.env.TZ;
      else process.env.TZ = previous;
    }
  });
}

test("記録なしなら候補の先頭3件を自動で選ぶ", () => {
  const plan = selectTomorrowPlan(tasks, "r", date, {}, [], []);
  assert.equal(plan.date, planDate);
  assert.deepEqual(ids(plan.tasks), ["progress", "early", "middle"]);
  assert.deepEqual(ids(plan.candidates), ["progress", "early", "middle", "later", "child"]);
});

test("記録の順序や重複によらず候補の並び順で選び、対象外のIDを除く", () => {
  const plan = selectTomorrowPlan(tasks, "r", date, { [planDate]: fixedRecord([
    "later", "done", "hold", "other", "missing", "parent", "buffer", "early", "later",
  ], planDate) }, [], []);
  assert.deepEqual(ids(plan.tasks), ["early", "later"]);
});

for (const planned of [[], ["done", "hold", "other", "missing", "parent", "buffer"]]) {
  test(`記録が空またはすべて対象外なら自動3件に戻る（${planned.length}件）`, () => {
    assert.deepEqual(ids(selectTomorrowPlan(tasks, "r", date, { [planDate]: fixedRecord(planned, planDate) }, [], []).tasks), ["progress", "early", "middle"]);
  });
}

test("別の日と別の担当者の予定は使わない", () => {
  const otherRecord: DailyScrumRecord = {
    date: planDate, goals: {}, resourcePlans: { other: { planTaskIds: ["later"], plannedTaskIds: [], blockedTaskIds: [] } },
  };
  assert.deepEqual(ids(selectTomorrowPlan(tasks, "r", date, {
    ["2026-11-19"]: fixedRecord(["later"], "2026-11-19"), [planDate]: otherRecord,
  }, [], []).tasks), ["progress", "early", "middle"]);
});

test("候補がなければ予定も空になる", () => {
  const plan = selectTomorrowPlan([task("done", { status: "done" })], "r", date, { [planDate]: fixedRecord(["done"], planDate) }, [], []);
  assert.deepEqual(plan.tasks, []);
  assert.deepEqual(plan.candidates, []);
});

test("未確定のきょうは自動3件、予定外は空で候補は既存の順", () => {
  const plan = selectTodayPlan(tasks, "r", date, {}, [], []);
  assert.equal(plan.fixed, false);
  assert.deepEqual(ids(plan.planned), ["progress", "early", "middle"]);
  assert.deepEqual(plan.unplanned, []);
  assert.deepEqual(ids(plan.candidates), ["progress", "early", "middle", "later", "child"]);
});

test("確定した予定は完了・保留も保存順に残し、対象外と重複を除く", () => {
  const saved = record([]);
  saved.resourcePlans.r.planTaskIds = ["done", "hold", "later", "done", "missing", "other", "parent", "buffer"];
  const plan = selectTodayPlan(tasks, "r", date, { [date]: saved }, [], []);
  assert.equal(plan.fixed, true);
  assert.deepEqual(ids(plan.planned), ["done", "hold", "later"]);
  assert.deepEqual(ids(plan.candidates), ["done", "hold", "later", "progress", "early", "middle", "child"]);
});

test("空の予定も確定済みとして自動選択に戻さない", () => {
  const saved = record([]);
  saved.resourcePlans.r.planTaskIds = [];
  const plan = selectTodayPlan(tasks, "r", date, { [date]: saved }, [], []);
  assert.equal(plan.fixed, true);
  assert.deepEqual(plan.planned, []);
});

test("予定外は当日の自分の実績か状態ログで選び、朝会の列にあるだけでは出さない", () => {
  const saved = record(["child", "progress"]);
  saved.resourcePlans.r.planTaskIds = ["progress"];
  const plan = selectTodayPlan(tasks, "r", date, { [date]: saved }, [
    { id: "l1", taskId: "early", resourceId: "r", date, hours: 2 },
    { id: "l2", taskId: "middle", resourceId: "other", date, hours: 2 },
    { id: "l3", taskId: "later", resourceId: "r", date: planDate, hours: 2 },
    { id: "l4", taskId: "other", resourceId: "r", date, hours: 2 },
  ], [
    { id: "s1", taskId: "done", date, progress: 100, remainingDuration: 0 },
    { id: "s2", taskId: "hold", date: planDate, progress: 0, remainingDuration: 8 },
  ]);
  assert.deepEqual(ids(plan.unplanned), ["early", "done"]);
});

test("予定から外した当日完了の作業は候補に残り、予定へ選び直せる", () => {
  const saved = record([]);
  saved.resourcePlans.r.planTaskIds = ["done"];
  const logs = [{ id: "s", taskId: "done", date, progress: 100, remainingDuration: 0 }];
  const select = () => selectTodayPlan(tasks, "r", date, { [date]: saved }, [], logs);
  assert.deepEqual(ids(select().planned), ["done"]);
  saved.resourcePlans.r.planTaskIds = [];
  assert.deepEqual(ids(select().unplanned), ["done"]);
  assert.deepEqual(ids(select().candidates), ["progress", "early", "middle", "later", "child", "done"]);
  saved.resourcePlans.r.planTaskIds = ["done"];
  assert.deepEqual(ids(select().planned), ["done"]);
  assert.deepEqual(select().unplanned, []);
});

test("予定外で時間を入れた保留作業は候補に入り、予定・進行中・予定外を重複させない", () => {
  const saved = record([]);
  saved.resourcePlans.r.planTaskIds = ["later", "later"];
  const logs = ["later", "early", "hold"].map(taskId => ({ id: taskId, taskId, resourceId: "r", date, hours: 2 }));
  const plan = selectTodayPlan(tasks, "r", date, { [date]: saved }, logs, [
    { id: "s", taskId: "hold", date, progress: 0, remainingDuration: 8 },
  ]);
  assert.deepEqual(ids(plan.unplanned), ["early", "hold"]);
  assert.deepEqual(ids(plan.candidates), ["later", "progress", "early", "middle", "child", "hold"]);
  assert.equal(new Set(ids(plan.candidates)).size, plan.candidates.length);
});

test("未確定なら完了・保留の当日入力があっても候補は変わらない", () => {
  const logs = ["done", "hold"].map(taskId => ({ id: taskId, taskId, resourceId: "r", date, hours: 2 }));
  const plan = selectTodayPlan(tasks, "r", date, {}, logs, [
    { id: "s", taskId: "done", date, progress: 100, remainingDuration: 0 },
  ]);
  assert.deepEqual(plan, selectTodayPlan(tasks, "r", date, {}, [], []));
});

const fixedRecord = (planTaskIds: string[], day = date): DailyScrumRecord => ({
  date: day, goals: {}, resourcePlans: { r: { planTaskIds, plannedTaskIds: [], blockedTaskIds: [] } },
});

for (const timezone of ["Asia/Tokyo", "America/Los_Angeles"]) {
  test(`${timezone}で前営業日が週末・祝日・月末・年末をローカル日付で越える`, () => {
    const previous = process.env.TZ;
    try {
      process.env.TZ = timezone;
      for (const [from, expected] of [
        ["2026-11-25", "2026-11-24"], ["2026-11-30", "2026-11-27"],
        [planDate, date], ["2026-12-01", "2026-11-30"], ["2027-01-04", "2026-12-31"],
      ]) assert.equal(previousWorkingDate(from), expected);
    } finally {
      if (previous === undefined) delete process.env.TZ;
      else process.env.TZ = previous;
    }
  });
}

test("予定未定義では朝会の列に作業があっても持ち越さない", () => {
  assert.deepEqual(carryOverTasks(tasks, "r", date, {}, [], []), []);
  assert.deepEqual(carryOverTasks(tasks, "r", date, { [date]: record(["later"]) }, [], []), []);
});

test("持ち越しは自分の末端作業だけを予定順にし、重複・完了・保留を除く", () => {
  const saved = fixedRecord(["child", "later", "done", "hold", "other", "parent", "buffer", "missing", "child"]);
  assert.deepEqual(ids(carryOverTasks(tasks, "r", date, { [date]: saved }, [], [])), ["child", "later"]);
});

test("自分の当日の時間がある作業は持ち越さず、別の日・他人の時間は除外理由にしない", () => {
  const saved = fixedRecord(["later", "early", "middle"]);
  const logs = [
    { id: "a", taskId: "later", resourceId: "r", date, hours: 1 },
    { id: "b", taskId: "early", resourceId: "other", date, hours: 2 },
    { id: "c", taskId: "middle", resourceId: "r", date: planDate, hours: 2 },
  ];
  assert.deepEqual(ids(carryOverTasks(tasks, "r", date, { [date]: saved }, logs, [])), ["early", "middle"]);
});

test("当日の状態ログがある作業は持ち越さず、別の日の状態ログは使わない", () => {
  const saved = fixedRecord(["later", "early"]);
  const logs = [
    { id: "a", taskId: "later", date, progress: 0, remainingDuration: 8 },
    { id: "b", taskId: "early", date: planDate, progress: 0, remainingDuration: 8 },
  ];
  assert.deepEqual(ids(carryOverTasks(tasks, "r", date, { [date]: saved }, [], logs)), ["early"]);
});

test("既定の予定は進行中を含む先頭3件を残し、持ち越しを候補順、候補外は末尾に足す", () => {
  const active = [task("a", { status: "in_progress" }), task("b"), task("c"), task("d"), task("e")];
  assert.deepEqual(ids(defaultPlanTasks(active, [active[4], active[0], active[3], task("extra")])), ["a", "b", "c", "d", "e", "extra"]);
});

test("あしたの自動予定と全解除の保存にはきょうの持ち越しを加えるが明示選択は保つ", () => {
  const saved = fixedRecord(["later", "child"]);
  const plan = selectTomorrowPlan(tasks, "r", date, { [date]: saved }, [], []);
  assert.deepEqual(plan.carryIds, ["later", "child"]);
  assert.deepEqual(ids(plan.tasks), ["progress", "early", "middle", "later", "child"]);
  const carry = carryOverTasks(tasks, "r", date, { [date]: saved }, [], []);
  assert.deepEqual(tomorrowPlanIds(plan.candidates, new Set(), carry), ids(plan.tasks));
  assert.deepEqual(tomorrowPlanIds(plan.candidates, new Set(["early"]), carry), ["early"]);
});

test("未確定のきょうは前営業日の持ち越しを加え、確定後は加えない", () => {
  const previous = previousWorkingDate(planDate);
  const records = { [previous]: fixedRecord(["later", "child"], previous) };
  const plan = selectTodayPlan(tasks, "r", planDate, records, [], []);
  assert.deepEqual(plan.carryIds, ["later", "child"]);
  assert.deepEqual(ids(plan.planned), ["progress", "early", "middle", "later", "child"]);
  for (const selected of [[], ["early"]]) {
    const fixed = selectTodayPlan(tasks, "r", planDate, { ...records, [planDate]: fixedRecord(selected, planDate) }, [], []);
    assert.deepEqual(fixed.carryIds, []);
    assert.deepEqual(ids(fixed.planned), selected);
  }
});

for (const selected of [undefined, ["early"]]) {
  test(`あしたの朝会の列は本人の選択に使わず、予定が未定義なら自動3件と持ち越しを返す（${JSON.stringify(selected)}）`, () => {
    const next = record(["middle"]);
    if (selected !== undefined) next.resourcePlans.r.planTaskIds = selected;
    const records = { [date]: fixedRecord(["later", "child"]), [planDate]: next };
    const plan = selectTomorrowPlan(tasks, "r", date, records, [], []);
    assert.deepEqual(ids(plan.tasks), selected ?? ["progress", "early", "middle", "later", "child"]);
    assert.deepEqual(plan.carryIds, ["later", "child"]);
  });
}

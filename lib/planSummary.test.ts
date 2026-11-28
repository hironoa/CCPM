import assert from "node:assert/strict";
import test from "node:test";
import { formatPlanDate, getPlanSummary } from "./planSummary.ts";
import type { Task } from "./types.ts";

const task = (id: string, updates: Partial<Task> = {}): Task => ({
  id, name: id, duration: 8, type: "regular", status: "todo", predecessors: [], progress: 0, ...updates,
});
const interval = (id: string, start: number, end: number, updates: Partial<Task> = {}): Task =>
  task(id, { resourceId: "person", startDate: new Date(start), endDate: new Date(end), ...updates });

test("通常タスクの最遅終了日とバッファを別に返し、親・バッファを工数から除外する", () => {
  const endDate = new Date(2026, 11, 3, 18);
  const bufferEndDate = new Date(2026, 11, 10, 18);
  const result = getPlanSummary([
    task("parent", { duration: 99, endDate }),
    task("a", { parentId: "parent", duration: 20, endDate: new Date(2026, 11, 2, 18) }),
    task("b", { duration: 31, endDate }),
    task("pb", { type: "project_buffer", endDate: bufferEndDate }),
    task("fb", { type: "feeding_buffer", endDate: new Date(2026, 11, 20) }),
  ]);
  assert.equal(result.endDate, endDate);
  assert.equal(result.bufferEndDate, bufferEndDate);
  assert.equal(result.taskCount, 2);
  assert.equal(result.totalHours, 51);
});

test("通常タスクの終了見込みは親の終了日も含む", () => {
  const endDate = new Date(2026, 11, 10);
  assert.equal(getPlanSummary([
    task("parent", { endDate }), task("leaf", { parentId: "parent", endDate: new Date(2026, 11, 3) }),
  ]).endDate, endDate);
});

test("終了日が無ければnull、空の計画は全件数・工数が0", () => {
  assert.deepEqual(getPlanSummary([]), {
    endDate: null, bufferEndDate: null, taskCount: 0, totalHours: 0,
    unestimatedCount: 0, unassignedCount: 0, overlappingCount: 0,
  });
  assert.equal(getPlanSummary([task("a")]).endDate, null);
});

test("バッファだけに終了日があっても通常タスクの見込みはnull", () => {
  const endDate = new Date(2026, 11, 10);
  const result = getPlanSummary([task("a"), task("pb", { type: "project_buffer", endDate })]);
  assert.equal(result.endDate, null);
  assert.equal(result.bufferEndDate, endDate);
});

test("仮は通常末端のみ、担当なしは未完了の通常末端のみを数える", () => {
  const result = getPlanSummary([
    task("parent", { isUnestimated: true }),
    task("a", { parentId: "parent", isUnestimated: true }),
    task("b", { resourceId: "person", isUnestimated: true }),
    task("done", { status: "done", isUnestimated: true }),
    task("hold", { status: "on_hold" }),
    task("pb", { type: "project_buffer", isUnestimated: true }),
    task("fb", { type: "feeding_buffer", isUnestimated: true }),
  ]);
  assert.equal(result.unestimatedCount, 3);
  assert.equal(result.unassignedCount, 2);
});

test("同じ担当の2期間が交差すると2件", () => {
  assert.equal(getPlanSummary([interval("a", 0, 20), interval("b", 10, 30)]).overlappingCount, 2);
});
test("終了と開始が接するだけなら0件", () => {
  assert.equal(getPlanSummary([interval("a", 0, 20), interval("b", 20, 30)]).overlappingCount, 0);
});
test("別の担当なら0件", () => {
  assert.equal(getPlanSummary([interval("a", 0, 20), interval("b", 10, 30, { resourceId: "other" })]).overlappingCount, 0);
});
test("完了済み・親・バッファ・担当なしは重なりの対象外", () => {
  const tasks = [interval("a", 0, 20)];
  for (const updates of [
    { status: "done" as const }, { type: "project_buffer" as const },
    { type: "feeding_buffer" as const }, { resourceId: undefined },
  ]) {
    assert.equal(getPlanSummary([...tasks, interval("b", 10, 30, updates)]).overlappingCount, 0);
  }
  assert.equal(getPlanSummary([
    ...tasks, interval("parent", 10, 30), task("child", { parentId: "parent" }),
  ]).overlappingCount, 0);
});
test("3件が連鎖して重なると重複計上せず3件", () => {
  assert.equal(getPlanSummary([
    interval("c", 30, 50), interval("a", 0, 20), interval("b", 10, 40),
  ]).overlappingCount, 3);
});
test("長い期間への包含と離れた期間も正しく数える", () => {
  assert.equal(getPlanSummary([
    interval("long", 0, 100), interval("a", 10, 20), interval("b", 30, 40), interval("alone", 100, 110),
  ]).overlappingCount, 3);
});
test("開始・終了がない期間、空・逆転期間は重なりの対象外", () => {
  for (const updates of [{ startDate: undefined }, { endDate: undefined }, { endDate: new Date(NaN) }]) {
    assert.equal(getPlanSummary([interval("a", 0, 20), interval("b", 10, 30, updates)]).overlappingCount, 0);
  }
  assert.equal(getPlanSummary([
    interval("a", 0, 20), interval("empty", 10, 10), interval("reversed", 15, 5),
  ]).overlappingCount, 0);
});
test("入力配列とタスクを変更しない", () => {
  const tasks = Object.freeze([Object.freeze(interval("b", 10, 30)), Object.freeze(interval("a", 0, 20))]);
  const before = tasks.map((item) => ({ ...item }));
  getPlanSummary(tasks);
  assert.deepEqual(tasks, before);
});

for (const timezone of ["Asia/Tokyo", "America/Los_Angeles"]) {
  test(`${timezone}: 通常タスクと終了日指定バッファの深夜の終了境界を補正して表示する`, () => {
    const previous = process.env.TZ;
    try {
      process.env.TZ = timezone;
      const endDate = new Date(2026, 11, 4);
      const bufferEndDate = new Date(2026, 11, 11);
      const result = getPlanSummary([
        task("a", { endDate }),
        task("pb", { type: "project_buffer", endDate: bufferEndDate, manualEndDate: bufferEndDate }),
      ]);
      assert.ok(result.endDate);
      assert.ok(result.bufferEndDate);
      assert.equal(formatPlanDate(result.endDate), "12月3日（木）");
      assert.equal(formatPlanDate(result.bufferEndDate), "12月10日（木）");
      assert.equal(result.endDate, endDate);
      assert.equal(result.bufferEndDate, bufferEndDate);
    } finally {
      if (previous === undefined) delete process.env.TZ;
      else process.env.TZ = previous;
    }
  });

  test(`${timezone}: 返すDateの時刻・参照を維持し、表示はローカルの日付にする`, () => {
    const previous = process.env.TZ;
    try {
      process.env.TZ = timezone;
      const endDate = new Date("2026-12-03T01:00:00Z");
      const bufferEndDate = new Date("2026-12-10T01:00:00Z");
      const result = getPlanSummary([task("a", { endDate }), task("pb", { type: "project_buffer", endDate: bufferEndDate })]);
      assert.equal(result.endDate, endDate);
      assert.equal(result.endDate?.getTime(), endDate.getTime());
      assert.equal(result.bufferEndDate, bufferEndDate);
      assert.equal(result.bufferEndDate?.getTime(), bufferEndDate.getTime());
      assert.equal(formatPlanDate(endDate), timezone === "Asia/Tokyo" ? "12月3日（木）" : "12月2日（水）");
      assert.equal(formatPlanDate(bufferEndDate), timezone === "Asia/Tokyo" ? "12月10日（木）" : "12月9日（水）");
    } finally {
      if (previous === undefined) delete process.env.TZ;
      else process.env.TZ = previous;
    }
  });
}

import assert from "node:assert/strict";
import test from "node:test";
import { missingResultDates } from "./missingResults.ts";
import { parseLocalDate } from "./todayTasks.ts";
import type { DailyLog, NonTaskLog, Task } from "./types.ts";

const tasks: Task[] = [{ id: "t", resourceId: "r", name: "作業", type: "regular", status: "todo", duration: 8, progress: 0, predecessors: [] }];
const daily = (date: string, resourceId?: string): DailyLog => ({ id: date, taskId: "t", date, hours: 1, resourceId });
const other = (date: string, noWork?: true): NonTaskLog => ({ id: date, resourceId: "r", date, hours: noWork ? 0 : 2, ...(noWork ? { noWork } : {}) });
const input = (updates: Partial<Parameters<typeof missingResultDates>[0]> = {}) => ({
  resourceId: "r", today: "2026-11-10", projectStartDate: null,
  tasks, dailyLogs: [daily("2026-10-30")], nonTaskLogs: [], ...updates,
});

for (const timezone of ["Asia/Tokyo", "America/Los_Angeles"]) {
  test(`${timezone}: 月初から前日までの営業日を古い順に返し、当日・土日・祝日は含めない`, () => {
    const previous = process.env.TZ;
    try {
      process.env.TZ = timezone;
      assert.deepEqual(missingResultDates(input()), ["2026-11-02", "2026-11-04", "2026-11-05", "2026-11-06", "2026-11-09"]);
      assert.deepEqual(missingResultDates(input({ projectStartDate: parseLocalDate("2026-11-05") })), ["2026-11-05", "2026-11-06", "2026-11-09"]);
    } finally { if (previous === undefined) delete process.env.TZ; else process.env.TZ = previous; }
  });
}
test("dailyLogは明示担当者を優先し、古いログは作業の担当者で判定する", () => {
  assert.deepEqual(missingResultDates(input({ dailyLogs: [daily("2026-10-30"), daily("2026-11-02"), daily("2026-11-04", "r"), daily("2026-11-05", "other")] })),
    ["2026-11-05", "2026-11-06", "2026-11-09"]);
});
test("作業以外の時間と作業なしのある日は除き、他人の記録では除かない", () => {
  assert.deepEqual(missingResultDates(input({ nonTaskLogs: [other("2026-11-02"), other("2026-11-04", true), { ...other("2026-11-05"), resourceId: "other" }] })),
    ["2026-11-05", "2026-11-06", "2026-11-09"]);
});
test("最初の実績より前は除く（作業の実績）", () => {
  assert.deepEqual(missingResultDates(input({ dailyLogs: [daily("2026-11-05")] })), ["2026-11-06", "2026-11-09"]);
});
test("最初の実績より前は除く（作業以外・作業なし）", () => {
  for (const noWork of [undefined, true] as const) assert.deepEqual(missingResultDates(input({ dailyLogs: [], nonTaskLogs: [other("2026-11-05", noWork)] })), ["2026-11-06", "2026-11-09"]);
});
test("本人の実績がなければ空", () => {
  assert.deepEqual(missingResultDates(input({ dailyLogs: [daily("2026-10-30", "other")], nonTaskLogs: [{ ...other("2026-10-30"), resourceId: "other" }] })), []);
});
test("最初の実績や開始日が当日以降なら空、当月初日も空", () => {
  assert.deepEqual(missingResultDates(input({ dailyLogs: [daily("2026-11-10")] })), []);
  assert.deepEqual(missingResultDates(input({ projectStartDate: parseLocalDate("2026-12-01") })), []);
  assert.deepEqual(missingResultDates(input({ today: "2026-11-01" })), []);
});

import { roundWorkHours, sumWorkHours } from "./workHoursMath.ts";
import assert from "node:assert/strict";
import test from "node:test";
import { monthRange, workedHoursOn, monthlyWorkSummary, formatTodayWorkHours, formatMeetingWorkHours } from "./workHours.ts";
import type { DailyLog, NonTaskLog, Resource, Task } from "./types.ts";

const resource: Resource = { id: "r", name: "鈴木", capacity: 8, monthlyHourLimit: 140 };
const tasks: Task[] = [{ id: "t", resourceId: "r", name: "作業", duration: 8, progress: 0, status: "todo", type: "regular", predecessors: [] }];
const log = (date: string, hours: number, resourceId?: string): DailyLog => ({ id: date, taskId: "t", date, hours, ...(resourceId ? { resourceId } : {}) });
const other = (date: string, hours: number): NonTaskLog => ({ id: date, resourceId: "r", date, hours });
const summary = (date: string, worked = 0, updates: Partial<Resource> = {}) => monthlyWorkSummary({ resource: { ...resource, ...updates }, date, tasks,
  dailyLogs: [log(date, worked)], nonTaskLogs: [] })!;

for (const timezone of ["Asia/Tokyo", "America/Los_Angeles"]) test(`${timezone}: 月の範囲・月境界・祝日と残り営業日`, () => {
  const previous = process.env.TZ;
  try {
    process.env.TZ = timezone;
    for (const [date, start, end] of [["2026-11-30", "2026-11-01", "2026-11-30"],
      ["2026-02-28", "2026-02-01", "2026-02-28"], ["2026-12-31", "2026-12-01", "2026-12-31"],
      ["2028-02-12", "2028-02-01", "2028-02-29"]]) assert.deepEqual(monthRange(date), { start, end });
    const result = monthlyWorkSummary({ resource, date: "2026-11-20", tasks,
      dailyLogs: [log("2026-10-31", 100), log("2026-11-01", 4), log("2026-11-20", 3), log("2026-11-21", 80), log("2026-12-01", 100)],
      nonTaskLogs: [other("2026-10-31", 50), other("2026-11-20", 2), other("2026-11-21", 50), other("2026-12-01", 50)] })!;
    assert.equal(result.worked, 9);
    // 23日は祝日。24〜27日と30日だけが残る。
    assert.equal(result.remainingWorkingDays, 5);
    assert.equal(summary("2026-11-30").remainingWorkingDays, 0);
    assert.equal(summary("2026-11-30").perDayAllowance, null);
  } finally { if (previous === undefined) delete process.env.TZ; else process.env.TZ = previous; }
});

test("ログの担当者を優先し、省略時は作業の担当者に帰属する", () => {
  const logs = [log("2026-11-20", 3), log("2026-11-20", 4, "helper")];
  assert.equal(workedHoursOn("r", "2026-11-20", tasks, logs, [other("2026-11-20", 2)]), 5);
  assert.equal(workedHoursOn("helper", "2026-11-20", tasks, logs, []), 4);
});
test("上限なし・ちょうどcapacity・警戒・超過・残り営業日0", () => {
  assert.equal(monthlyWorkSummary({ resource: { id: "r", name: "鈴木", capacity: 8 }, date: "2026-11-20", tasks, dailyLogs: [], nonTaskLogs: [] }), null);
  assert.equal(summary("2026-11-20", 100).perDayAllowance, 8);
  assert.equal(summary("2026-11-20", 100).atRisk, false);
  assert.equal(summary("2026-11-20", 100.01).atRisk, true);
  const exceeded = summary("2026-11-20", 143);
  assert.equal(exceeded.exceeded, true);
  assert.equal(exceeded.atRisk, false);
  assert.equal(exceeded.remainingHours, 0);
  assert.equal(summary("2026-11-30", 138).atRisk, false);
});
test("きょうと朝会の文を組み立てる", () => {
  const normal = { ...summary("2026-11-20", 96), remainingWorkingDays: 8, perDayAllowance: 5.5 };
  assert.equal(formatTodayWorkHours(normal), "今月の稼働は 96.0 / 140 時間。残り8営業日、1日あたり5.5時間までです。");
  assert.equal(formatTodayWorkHours(summary("2026-11-30", 138)), "今月の稼働は 138.0 / 140 時間です。");
  assert.equal(formatTodayWorkHours(summary("2026-11-20", 143)), "今月の稼働は 143.0 / 140 時間。上限を3.0時間超えています。");
  assert.equal(formatMeetingWorkHours("鈴木", { ...summary("2026-11-20", 132), perDayAllowance: 2 }), "鈴木さん：今月 132.0 / 140 時間。このままだと上限を超えます（1日あたり2.0時間まで）。");
  assert.equal(formatMeetingWorkHours("鈴木", summary("2026-11-20", 143)), "鈴木さん：今月 143.0 / 140 時間。上限を3.0時間超えています。");
});

test("作業なし0時間は日次・月次合計と朝会の文を変えない", () => {
  const date = "2026-11-20";
  const dailyLogs = [log(date, 4)];
  const noWork: NonTaskLog[] = [{ ...other(date, 0), noWork: true }, { ...other("2026-11-19", 0), noWork: true }];
  assert.equal(workedHoursOn("r", date, tasks, dailyLogs, noWork), 4);
  const before = monthlyWorkSummary({ resource, date, tasks, dailyLogs, nonTaskLogs: [] })!;
  const after = monthlyWorkSummary({ resource, date, tasks, dailyLogs, nonTaskLogs: noWork })!;
  assert.deepEqual(after, before);
  assert.equal(formatMeetingWorkHours("鈴木", after), formatMeetingWorkHours("鈴木", before));
});

test("工数の合計と差分を小数4桁で丸め、入力ログは変更しない", () => {
  const logs = [1.14, 1.14, 1.14, 1.14, 1.14, 1.15, 1.15].map(hours => ({ hours }));
  assert.equal(sumWorkHours(logs), 8);
  assert.equal(sumWorkHours([{ hours: 0.1 }, { hours: 0.1 }, { hours: 0.1 }]), 0.3);
  assert.equal(sumWorkHours([]), 0);
  assert.equal(sumWorkHours([{ hours: 0.00004 }, { hours: 0.00004 }]), 0.0001);
  assert.equal(roundWorkHours(2.34567), 2.3457);
  assert.equal(roundWorkHours(1 - 0.7), 0.3);
  assert.deepEqual(logs.map(log => log.hours), [1.14, 1.14, 1.14, 1.14, 1.14, 1.15, 1.15]);
});

test("担当者の日次・月次の実績合計と残時間にも浮動小数点誤差を残さない", () => {
  const dailyLogs = [log("2026-12-01", 0.1), log("2026-12-01", 0.1)];
  const nonTaskLogs = [other("2026-12-01", 0.1)];
  assert.equal(workedHoursOn("r", "2026-12-01", tasks, dailyLogs, nonTaskLogs), 0.3);
  const result = monthlyWorkSummary({ resource: { ...resource, monthlyHourLimit: 1 }, date: "2026-12-01", tasks, dailyLogs, nonTaskLogs })!;
  assert.equal(result.worked, 0.3);
  assert.equal(result.remainingHours, 0.7);
});

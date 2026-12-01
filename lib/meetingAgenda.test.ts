import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildMeetingAgenda, formatCaseSignalSentences, formatDelaySentence, formatSignalSentence, formatWorkAmount,
  previousWorkingDate, remainingIncreaseOn,
} from "./meetingAgenda.ts";
import type { Countermeasure, DailyLog, Resource, Task, TaskStatusLog } from "./types.ts";

// 2026-12-01 は火曜。前の稼働日は 11-30（月）。
const meeting = "2026-12-01";
const reportDay = "2026-11-30";
const task = (id: string, overrides: Partial<Task> = {}): Task => ({ id, name: id, type: "regular", predecessors: [],
  resourceId: "r1", duration: 16, actualDuration: 0, remainingDuration: 16, progress: 0, status: "in_progress", ...overrides });
const statusLog = (taskId: string, date: string, remainingDuration: number, overrides: Partial<TaskStatusLog> = {}): TaskStatusLog =>
  ({ id: `${taskId}:${date}`, taskId, date, progress: 0, remainingDuration, ...overrides });
const hours = (taskId: string, date: string, value: number, resourceId = "r1"): DailyLog =>
  ({ id: `${taskId}:${date}:h`, taskId, date, hours: value, resourceId });
const resources: Resource[] = [{ id: "r1", name: "鈴木", capacity: 8 }, { id: "r2", name: "高橋", capacity: 8 }];
const measure = (overrides: Partial<Countermeasure> = {}): Countermeasure =>
  ({ id: "m", action: "実機の予約を前倒しする", owner: "佐藤", createdDate: reportDay, ...overrides });
const agenda = (input: Partial<Parameters<typeof buildMeetingAgenda>[0]> = {}) =>
  buildMeetingAgenda({ date: meeting, tasks: [], resources, dailyLogs: [], taskStatusLogs: [], countermeasures: [], ...input });

test("前の稼働日は土日と祝日を飛ばす", () => {
  assert.equal(previousWorkingDate("2026-12-01"), "2026-11-30");
  assert.equal(previousWorkingDate("2026-11-30"), "2026-11-27"); // 月曜の前は金曜
  assert.equal(previousWorkingDate("2026-11-24"), "2026-11-20"); // 11/23 は勤労感謝の日、21・22 は土日
});

test("残りが前の日の終わりより増えた日だけを、遅れとして返す", () => {
  const item = task("a");
  const logs = [statusLog("a", "2026-11-27", 16), statusLog("a", reportDay, 32, { remainingIncreaseReason: "待ちが発生した" })];
  assert.deepEqual(remainingIncreaseOn(item, reportDay, [], logs), { date: reportDay, before: 16, after: 32, reason: "待ちが発生した" });
  // 報告のない日、減った日、変わらない日は遅れにしない。
  assert.equal(remainingIncreaseOn(item, meeting, [], logs), null);
  assert.equal(remainingIncreaseOn(item, reportDay, [], [statusLog("a", "2026-11-27", 16), statusLog("a", reportDay, 12)]), null);
  assert.equal(remainingIncreaseOn(item, reportDay, [], [statusLog("a", "2026-11-27", 16), statusLog("a", reportDay, 16)]), null);
});

test("記録が1つも無い作業は、見積もりを前の日の残りとして比べる", () => {
  assert.deepEqual(remainingIncreaseOn(task("a"), reportDay, [], [statusLog("a", reportDay, 20)]), { date: reportDay, before: 16, after: 20 });
  // 前の日までにかけた時間は、前の日の残りから引く。
  assert.deepEqual(remainingIncreaseOn(task("a"), reportDay, [hours("a", "2026-11-27", 4)], [statusLog("a", reportDay, 14)]),
    { date: reportDay, before: 12, after: 14 });
});

test("時間は1日以上を日で、それ未満を時間で読む", () => {
  assert.equal(formatWorkAmount(16, 8), "2日");
  assert.equal(formatWorkAmount(12, 8), "1.5日");
  assert.equal(formatWorkAmount(4, 8), "4時間");
  assert.equal(formatWorkAmount(4, 0), "4時間");
});

test("信号の文は、余裕の使い方と進み具合を1文ずつで言う", () => {
  const base = { zone: "warning" as const, workingHoursPerDay: 8 };
  assert.equal(formatSignalSentence({ ...base, projectBuffer: 80, consumedHours: 32, ccProgress: 30.4 }),
    "余裕10日のうち4日を使いました。作業は30%まで終わっています。");
  assert.equal(formatSignalSentence({ ...base, projectBuffer: 80, consumedHours: 0, ccProgress: 0 }),
    "余裕10日は、まだ使っていません。作業は0%まで終わっています。");
  assert.equal(formatSignalSentence({ ...base, projectBuffer: 0, consumedHours: 0, ccProgress: 120 }),
    "余裕はまだ使っていません。作業は100%まで終わっています。");
  assert.equal(formatSignalSentence({ ...base, projectBuffer: 0, consumedHours: 8, ccProgress: 50 }),
    "余裕がないまま、1日遅れています。作業は50%まで終わっています。");
});

test("前の朝会までに決めた対策を、期限の近い順に確かめる。きょう決めた分と済んだ分は出さない", () => {
  const result = agenda({ countermeasures: [
    measure({ id: "late", dueDate: "2026-12-05" }), measure({ id: "soon", dueDate: "2026-11-30" }),
    measure({ id: "none" }), measure({ id: "today", createdDate: meeting }), measure({ id: "done", doneDate: reportDay }),
  ] });
  assert.deepEqual(result.followUps.map(item => item.id), ["soon", "late", "none"]);
});

test("遅れは、全体が遅れる作業を先に、超過の大きい順に並べる。完了・親・バッファは出さない", () => {
  const tasks = [
    task("small", { actualDuration: 10, remainingDuration: 8 }),                     // 超過 2
    task("big", { actualDuration: 10, remainingDuration: 16 }),                      // 超過 10
    task("critical", { actualDuration: 10, remainingDuration: 7, isCritical: true }), // 超過 1
    task("ontime", { actualDuration: 8, remainingDuration: 8 }),
    task("finished", { actualDuration: 30, remainingDuration: 0, status: "done", progress: 100 }),
    task("parent", { actualDuration: 99 }), task("child", { parentId: "parent" }),
    task("buffer", { type: "project_buffer", actualDuration: 99 }),
  ];
  const result = agenda({ tasks });
  assert.deepEqual(result.delays.map(item => item.task.id), ["critical", "big", "small"]);
  assert.deepEqual(result.delays.map(item => item.overrunHours), [1, 10, 2]);
});

test("残りが増えた報告は、前の稼働日の分も朝会の日の分も拾う", () => {
  const tasks = [task("a"), task("b"), task("c")];
  const result = agenda({ tasks, taskStatusLogs: [
    statusLog("a", reportDay, 20, { remainingIncreaseReason: "割り込みが入った" }),
    statusLog("b", meeting, 24),
    statusLog("c", "2026-11-26", 40), // 古い日の増加は話題にしない。超過も無い（task.remainingDuration は 16）。
  ] });
  assert.deepEqual(result.delays.map(item => [item.task.id, item.increase?.date]), [["b", meeting], ["a", reportDay]]);
  assert.equal(formatDelaySentence(result.delays[1], 8), "残りが2日から2.5日に増えました。理由は「割り込みが入った」です。");
  assert.equal(formatDelaySentence(result.delays[0], 8), "残りが2日から3日に増えました。理由はまだ聞いていません。");
});

test("遅れの文は、増えた報告が無ければ見積もりとの差だけを言う", () => {
  const [delay] = agenda({ tasks: [task("a", { actualDuration: 10, remainingDuration: 10 })] }).delays;
  assert.equal(formatDelaySentence(delay, 8), "見積もりより4時間多くかかる見込みです。");
});

test("作業に結びつく未完了の対策を、遅れと困りごとに添える。済んだ対策は添えない", () => {
  const tasks = [task("a", { actualDuration: 10, remainingDuration: 10, status: "on_hold", onHoldReason: "回答待ち" })];
  const open = agenda({ tasks, countermeasures: [measure({ taskId: "a", createdDate: meeting })] });
  assert.equal(open.delays[0].countermeasure?.id, "m");
  assert.equal(open.troubles[0].countermeasure?.id, "m");
  const done = agenda({ tasks, countermeasures: [measure({ taskId: "a", doneDate: meeting })] });
  assert.equal(done.delays[0].countermeasure, undefined);
  assert.equal(done.troubles[0].countermeasure, undefined);
});

test("困りごとは、保留の理由と解決していない課題を出す", () => {
  const tasks = [
    task("held", { status: "on_hold", onHoldReason: " 回路担当の回答待ち " }),
    task("noReason", { status: "on_hold" }),
    task("issue", { issues: [
      { id: "i1", text: "誤検知が多い", status: "active", createdAt: "2026-11-30T00:00:00Z" },
      { id: "i2", text: "解決済み", status: "resolved", createdAt: "2026-11-30T00:00:00Z" },
    ] }),
    task("finished", { status: "done", issues: [{ id: "i3", text: "古い", status: "active", createdAt: "2026-11-30T00:00:00Z" }] }),
  ];
  assert.deepEqual(agenda({ tasks }).troubles.map(item => [item.key, item.text]), [
    ["hold:held", "回路担当の回答待ち"], ["hold:noReason", "理由は未入力"], ["issue:issue:i1", "誤検知が多い"],
  ]);
});

test("計画の穴は、時間が仮の作業と担当のない作業。完了した作業は数えない", () => {
  const tasks = [
    task("rough", { isUnestimated: true }), task("nobody", { resourceId: undefined }),
    task("doneRough", { isUnestimated: true, status: "done" }), task("fine"),
  ];
  const result = agenda({ tasks });
  assert.deepEqual(result.unestimated.map(item => item.id), ["rough"]);
  assert.deepEqual(result.unassigned.map(item => item.id), ["nobody"]);
});

test("進行中の作業があるのに、前の稼働日の時間も残りも入れていない人を挙げる", () => {
  const tasks = [task("a", { resourceId: "r1" }), task("b", { resourceId: "r2" })];
  assert.deepEqual(agenda({ tasks }).missingReporters.map(item => item.name), ["鈴木", "高橋"]);
  // 時間だけ、残りだけ、のどちらでも入力ありとする。
  assert.deepEqual(agenda({ tasks, dailyLogs: [hours("a", reportDay, 4)] }).missingReporters.map(item => item.name), ["高橋"]);
  assert.deepEqual(agenda({ tasks, taskStatusLogs: [statusLog("b", reportDay, 8)] }).missingReporters.map(item => item.name), ["鈴木"]);
  // 別の日の入力は数えない。進行中の作業が無い人は挙げない。
  assert.deepEqual(agenda({ tasks, dailyLogs: [hours("a", "2026-11-27", 4)] }).missingReporters.map(item => item.name), ["鈴木", "高橋"]);
  assert.deepEqual(agenda({ tasks: [task("a", { status: "todo" }), task("b", { resourceId: "r2", status: "on_hold" })] }).missingReporters, []);
});

test("ほかの人の作業を手伝って時間を入れた人も、入力ありとする", () => {
  const tasks = [task("a", { resourceId: "r1" }), task("b", { resourceId: "r2" })];
  const result = agenda({ tasks, dailyLogs: [hours("a", reportDay, 4, "r2")] });
  assert.deepEqual(result.missingReporters.map(item => item.name), ["鈴木"]);
});

const caseThresholds = { startYellow: 30, endYellow: 30, startRed: 70, endRed: 70 };
const caseMetric = (caseId: string, bufferConsumption: number) => ({ caseId, name: `案件${caseId}`, ccProgress: 0, bufferConsumption });

test("案件の信号は注意・危険だけを名前と消費率付きで読む", () => {
  assert.deepEqual(formatCaseSignalSentences([caseMetric("A", 85), caseMetric("B", 62), caseMetric("C", 20)], caseThresholds), [
    { caseId: "A", zone: "danger", sentence: "案件A：赤（余裕の 85% を使いました）" },
    { caseId: "B", zone: "warning", sentence: "案件B：黄（余裕の 62% を使いました）" },
  ]);
});

test("全案件が安全、または案件が無ければ信号の文を足さない", () => {
  assert.deepEqual(formatCaseSignalSentences([caseMetric("A", 0), caseMetric("B", 30)], caseThresholds), []);
  assert.deepEqual(formatCaseSignalSentences([], caseThresholds), []);
});

test("案件の信号は危険・注意の順で、同じ信号なら元の並びを保つ", () => {
  const result = formatCaseSignalSentences([
    caseMetric("A", 50), caseMetric("B", 80), caseMetric("C", 100), caseMetric("D", 60),
  ], caseThresholds);
  assert.deepEqual(result.map(item => item.caseId), ["B", "C", "A", "D"]);
});

test("案件の信号も全体と同じ進捗に応じたしきい値で決める", () => {
  assert.deepEqual(formatCaseSignalSentences([{ ...caseMetric("A", 50), ccProgress: 100 }],
    { startYellow: 0, endYellow: 60, startRed: 30, endRed: 90 }), []);
});

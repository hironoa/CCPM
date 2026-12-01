import assert from "node:assert/strict";
import test from "node:test";
import type { DailyLog, Task, TaskStatusLog } from "../types.ts";
import { getCaseFeverMetrics, getCaseFeverMetricsAtDate } from "./caseFeverMetrics.ts";
import { calculateSchedule } from "./cpm.ts";
import { getFeverMetrics, getFeverMetricsAtDate, getFeverMetricsAtDateIndexed } from "./feverMetrics.ts";
import type { ScheduleInput } from "./types.ts";

const task = (id: string, duration: number, updates: Partial<Task> = {}): Task => ({
  id, name: id, duration, type: "regular", status: "todo", progress: 0,
  predecessors: [], earlyFinish: new Date(2026, 8, 8),
  baselineEarlyFinish: new Date(2026, 8, 8), ...updates,
});
const input = (tasks: Task[]): ScheduleInput => ({
  tasks, resources: [], projectStartDate: new Date(2026, 8, 7), workingHoursPerDay: 6,
  bufferConfig: { type: "ratio", ratio: 50, hours: 99, endDate: new Date(2026, 8, 30),
    feedingBufferRatio: 50, feedingBufferMode: "task" },
});
const today = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
};

test("案件の順番を保ち、遅れた案件だけバッファを消費する", () => {
  const plan = input([
    task("B", 0), task("A", 0),
    task("a", 6, { parentId: "A", earlyFinish: new Date(2026, 8, 9) }),
    task("b", 6, { parentId: "B" }),
  ]);
  const before = structuredClone(plan);
  const [b, a] = getCaseFeverMetrics(plan);
  assert.deepEqual([b.caseId, a.caseId], ["B", "A"]);
  assert.equal(b.consumedHours, 0);
  assert.equal(a.consumedHours, 6);
  assert.equal(a.projectBuffer, 3);
  assert.equal(a.remainingBuffer, -3);
  assert.equal(a.bufferConsumption, 200);
  assert.equal(a.baselineFinish, new Date(2026, 8, 8).getTime());
  assert.equal(a.forecastFinish, new Date(2026, 8, 9).getTime());
  assert.deepEqual(plan, before);
});

test("他案件とバッファを経由しても手前の自案件の作業を拾う", () => {
  const plan = input([
    task("A", 0), task("B", 0),
    task("a1", 6, { parentId: "A", progress: 100 }),
    task("b", 100, { parentId: "B", drivingPredecessorId: "a1" }),
    task("fb", 100, { type: "feeding_buffer", parentId: "A", drivingPredecessorId: "b" }),
    task("a2", 6, { parentId: "A", earlyFinish: new Date(2026, 8, 9), drivingPredecessorId: "fb" }),
  ]);
  const [a] = getCaseFeverMetrics(plan);
  assert.equal(a.projectBuffer, 6);
  assert.equal(a.ccProgress, 50);
});

test("終端が同着なら自案件のチェーン工数が大きい方を選ぶ", () => {
  const tasks = [task("A", 0), task("B", 0),
    task("outside", 100, { parentId: "B" }),
    task("a", 3, { parentId: "A", progress: 100, drivingPredecessorId: "outside" }),
    task("b", 6, { parentId: "A", progress: 0 })];
  for (const ordered of [tasks, [...tasks].reverse()]) {
    const a = getCaseFeverMetrics(input(ordered)).find(t => t.caseId === "A")!;
    assert.equal(a.projectBuffer, 3);
    assert.equal(a.ccProgress, 0);
  }
});

test("終端とチェーン工数が同着ならID昇順で決める", () => {
  const tasks = [task("A", 0), task("z", 6, { parentId: "A" }),
    task("a", 6, { parentId: "A", progress: 100 })];
  assert.deepEqual(getCaseFeverMetrics(input(tasks)), getCaseFeverMetrics(input([...tasks].reverse())));
  assert.equal(getCaseFeverMetrics(input(tasks))[0].ccProgress, 100);
});

test("案件がない場合は空配列", () => {
  assert.deepEqual(getCaseFeverMetrics(input([])), []);
  assert.deepEqual(getCaseFeverMetrics(input([task("leaf", 6)])), []);
  assert.deepEqual(getCaseFeverMetrics(input([
    task("pb", 0, { type: "project_buffer" }), task("child", 6, { parentId: "pb" }),
  ])), []);
});

test("作業のない案件は完了日時も含めて0を返す", () => {
  const result = getCaseFeverMetrics(input([
    task("A", 0), task("fb", 6, { parentId: "A", type: "feeding_buffer" }),
  ]));
  assert.deepEqual(result, [{ caseId: "A", name: "A", ccProgress: 0, projectBuffer: 0,
    consumedHours: 0, remainingBuffer: 0, bufferConsumption: 0, baselineFinish: 0, forecastFinish: 0 }]);
});

test("入れ子の親は案件や作業に数えず、葉の作業だけで算定する", () => {
  const [a] = getCaseFeverMetrics(input([
    task("A", 999), task("nested", 999, { parentId: "A" }),
    task("a", 6, { parentId: "nested", progress: 50 }),
    task("pb", 999, { parentId: "A", type: "project_buffer", earlyFinish: new Date(2026, 9, 1) }),
  ]));
  assert.equal(a.projectBuffer, 3);
  assert.equal(a.ccProgress, 50);
  assert.equal(a.consumedHours, 0);
});

for (const type of ["ratio", "hours", "endDate"] as const) {
  test(`設定が${type}でも案件はratioで安全余裕をプールする`, () => {
    const plan = input([task("A", 0), task("a", 6, { parentId: "A", originalEstimate: 18 })]);
    plan.bufferConfig.type = type;
    assert.equal(getCaseFeverMetrics(plan)[0].projectBuffer, 6);
  });
}

test("駆動先行タスクが循環しても各作業を一度だけ拾う", () => {
  const [a] = getCaseFeverMetrics(input([
    task("A", 0), task("a", 6, { parentId: "A", progress: 100, drivingPredecessorId: "b" }),
    task("b", 6, { parentId: "A", drivingPredecessorId: "a" }),
  ]));
  assert.equal(a.projectBuffer, 6);
  assert.equal(a.ccProgress, 50);
});

test("ratioが0で遅れた案件も消費率100%を返す", () => {
  const plan = input([task("A", 0), task("a", 6, { parentId: "A", earlyFinish: new Date(2026, 8, 9) })]);
  plan.bufferConfig.ratio = 0;
  assert.equal(getCaseFeverMetrics(plan)[0].bufferConsumption, 100);
});

test("過去日の実績と状態記録で案件の進捗と消費を復元する", () => {
  const plan = input([task("A", 0), task("a", 6, { parentId: "A", progress: 100, actualDuration: 6, remainingDuration: 0 })]);
  plan.tasks = calculateSchedule(plan);
  const before = structuredClone(plan);
  const daily: DailyLog[] = [
    { id: "d1", taskId: "a", date: "2026-09-07", hours: 3 },
    { id: "d2", taskId: "a", date: "2026-09-08", hours: 3 },
    { id: "future", taskId: "a", date: "2026-09-10", hours: 100 },
  ];
  const status: TaskStatusLog[] = [
    { id: "s1", taskId: "a", date: "2026-09-07", progress: 25, remainingDuration: 9 },
    { id: "s2", taskId: "a", date: "2026-09-09", progress: 100, remainingDuration: 0 },
  ];
  const [first] = getCaseFeverMetricsAtDate(plan, daily, status, "2026-09-07");
  const [second] = getCaseFeverMetricsAtDate(plan, daily, status, "2026-09-09");
  assert.equal(first.ccProgress, 25);
  assert.equal(first.consumedHours, 6);
  assert.equal(second.ccProgress, 100);
  assert.equal(second.consumedHours, 0);
  assert.deepEqual(plan, before);
});

test("今日の案件指標は入力をそのまま使い、履歴記録で再計算しない", () => {
  const plan = input([task("A", 0), task("a", 6, { parentId: "A", progress: 70, earlyFinish: new Date(2026, 8, 9) })]);
  const status: TaskStatusLog[] = [{ id: "s", taskId: "a", date: today(), progress: 0, remainingDuration: 100 }];
  assert.deepEqual(getCaseFeverMetricsAtDate(plan, [], status, today()), getCaseFeverMetrics(plan));
});

test("全体指標のratioと今日・過去日・索引付きの既存結果を維持する", () => {
  const plan = input([task("a", 6, { isCritical: true, originalEstimate: 18, progress: 50,
    earlyFinish: new Date(2026, 8, 9) })]);
  const expected = { ccProgress: 50, projectBuffer: 6, consumedHours: 6, remainingBuffer: 0,
    bufferConsumption: 100, baselineFinish: new Date(2026, 8, 8).getTime(), forecastFinish: new Date(2026, 8, 9).getTime() };
  assert.deepEqual(getFeverMetrics(plan), expected);
  assert.deepEqual(getFeverMetricsAtDate(plan, [], [], today()), expected);
  const status: TaskStatusLog[] = [{ id: "s", taskId: "a", date: "2026-09-07", progress: 25, remainingDuration: 9 }];
  const daily: DailyLog[] = [{ id: "d", taskId: "a", date: "2026-09-07", hours: 3 }];
  const historical = { ...expected, ccProgress: 25 };
  assert.deepEqual(getFeverMetricsAtDate(plan, daily, status, "2026-09-07"), historical);
  assert.deepEqual(getFeverMetricsAtDateIndexed(plan, daily, status, "2026-09-07", {
    daily: new Map([["a", daily]]), status: new Map([["a", status]]),
  }), historical);
});

test("駆動先行が未設定でも論理依存の3作業からバッファと加重進捗を求める", () => {
  const plan = input([
    task("case", 0),
    task("A", 6, { parentId: "case", progress: 100 }),
    task("B", 12, { parentId: "case", predecessors: ["A"], progress: 50 }),
    task("C", 18, { parentId: "case", predecessors: ["B"], earlyFinish: new Date(2026, 8, 9) }),
  ]);
  const before = structuredClone(plan);
  const [result] = getCaseFeverMetrics(plan);
  assert.equal(result.projectBuffer, 18);
  assert.equal(result.ccProgress, 12 / 36 * 100);
  assert.deepEqual(plan, before);
});

test("駆動先行が未設定でも他案件を挟む論理依存を逆走する", () => {
  const [result] = getCaseFeverMetrics(input([
    task("case1", 0), task("case2", 0),
    task("A", 6, { parentId: "case1", progress: 100 }),
    task("X", 100, { parentId: "case2", predecessors: ["A"] }),
    task("C", 12, { parentId: "case1", predecessors: ["X"], earlyFinish: new Date(2026, 8, 9) }),
  ]));
  assert.equal(result.projectBuffer, 9);
  assert.equal(result.ccProgress, 6 / 18 * 100);
});

test("駆動先行が未設定でも親の先行指定を葉に解決してたどる", () => {
  const [result] = getCaseFeverMetrics(input([
    task("case", 0), task("parent", 0, { parentId: "case" }),
    task("A", 6, { parentId: "parent", progress: 100 }),
    task("B", 12, { parentId: "parent", predecessors: ["A"], progress: 50, earlyFinish: new Date(2026, 8, 9) }),
    task("C", 18, { parentId: "case", predecessors: ["parent"], earlyFinish: new Date(2026, 8, 10) }),
  ]));
  assert.equal(result.projectBuffer, 18);
  assert.equal(result.ccProgress, 12 / 36 * 100);
});

test("資源均し無しでcalculateScheduleを通しても案件チェーンが縮まない", () => {
  const plan = input([
    task("case", 0),
    task("A", 6, { parentId: "case", progress: 100 }),
    task("B", 12, { parentId: "case", predecessors: ["A"], progress: 50 }),
    task("C", 18, { parentId: "case", predecessors: ["B"] }),
  ]);
  plan.tasks = calculateSchedule(plan);
  assert.ok(plan.tasks.every(t => t.drivingPredecessorId === undefined));
  const [result] = getCaseFeverMetrics(plan);
  assert.equal(result.projectBuffer, 18);
  assert.equal(result.ccProgress, 12 / 36 * 100);
});

test("手動開始が先行完了より遅い案件指標は駆動先行の記録有無で変わらない", () => {
  const plan = input([
    task("case", 0),
    task("A", 6, { parentId: "case", progress: 100, actualDuration: 6, remainingDuration: 0 }),
    task("B", 6, { parentId: "case", predecessors: ["A"],
      manualStartDate: new Date(2026, 8, 9), remainingDuration: 9 }),
  ]);
  const unrecorded = { ...plan, tasks: calculateSchedule(plan) };
  const recorded = { ...plan, tasks: calculateSchedule({ ...plan,
    tasks: plan.tasks.map(t => t.id === "A" ? { ...t, drivingPredecessorId: null } : t),
  }) };
  assert.ok(unrecorded.tasks.every(t => t.drivingPredecessorId === undefined));
  assert.equal(recorded.tasks.find(t => t.id === "B")!.drivingPredecessorId, null);
  const [result] = getCaseFeverMetrics(unrecorded);
  assert.deepEqual(getCaseFeverMetrics(unrecorded), getCaseFeverMetrics(recorded));
  assert.equal(result.projectBuffer, 3);
  assert.equal(result.ccProgress, 0);
  assert.equal(result.consumedHours, 3);
  assert.equal(result.bufferConsumption, 100);
});

test("手動開始が先行完了より早ければ未記録でも先行を案件チェーンに含める", () => {
  const plan = input([
    task("case", 0),
    task("A", 6, { parentId: "case", progress: 100, actualDuration: 6, remainingDuration: 0 }),
    task("B", 6, { parentId: "case", predecessors: ["A"],
      manualStartDate: new Date(2026, 8, 7), remainingDuration: 9 }),
  ]);
  const unrecorded = { ...plan, tasks: calculateSchedule(plan) };
  const recorded = { ...plan, tasks: calculateSchedule({ ...plan,
    tasks: plan.tasks.map(t => t.id === "A" ? { ...t, drivingPredecessorId: null } : t),
  }) };
  assert.ok(unrecorded.tasks.every(t => t.drivingPredecessorId === undefined));
  assert.equal(recorded.tasks.find(t => t.id === "B")!.drivingPredecessorId, "A");
  const [result] = getCaseFeverMetrics(unrecorded);
  assert.deepEqual(getCaseFeverMetrics(unrecorded), getCaseFeverMetrics(recorded));
  assert.equal(result.projectBuffer, 6);
  assert.equal(result.ccProgress, 50);
  assert.equal(result.bufferConsumption, 50);
});

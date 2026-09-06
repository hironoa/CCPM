import assert from "node:assert/strict";
import test from "node:test";
import type { Task } from "../types.ts";
import { calculateSchedule } from "./cpm.ts";
import { levelResources } from "./levelResources.ts";
import { calculateProjectBufferHours, insertFeedingBuffers } from "./buffers.ts";
import type { ScheduleInput } from "./types.ts";

const task = (id: string, duration: number, updates: Partial<Task> = {}): Task => ({
  id, name: id, duration, type: "regular", status: "todo", progress: 0,
  predecessors: [], ...updates,
});
const input = (tasks: Task[]): ScheduleInput => ({
  tasks, resources: ["A", "B", "C"].map(id => ({ id, name: id, capacity: 6 })),
  projectStartDate: new Date(2026, 8, 7), workingHoursPerDay: 6,
  bufferConfig: { type: "ratio", ratio: 50, hours: 12, endDate: null,
    feedingBufferRatio: 50, feedingBufferMode: "task" },
});

test("資源均し後の工数変更で駆動経路とPBを同じ再計算内で更新する", () => {
  const plan = input([
    task("A", 12, { resourceId: "A" }), task("B", 6, { resourceId: "B" }),
    task("C", 6, { resourceId: "C", predecessors: ["A", "B"] }),
    task("PB", 0, { type: "project_buffer" }),
  ]);
  plan.tasks = calculateSchedule(plan);
  plan.tasks = levelResources(plan);
  plan.tasks = calculateSchedule(plan);
  plan.tasks = plan.tasks.map(t => t.id === "B" ? { ...t, duration: 24 } : t);
  const result = calculateSchedule(plan);
  assert.deepEqual(result.filter(t => t.type === "regular" && t.isCritical).map(t => t.id), ["B", "C"]);
  assert.equal(result.find(t => t.id === "C")?.drivingPredecessorId, "B");
  assert.equal(result.find(t => t.id === "PB")?.originalBufferDuration, 15);
  assert.deepEqual(calculateSchedule({ ...plan, tasks: result }), result);
});

test("未割当タスクは並列に配置し、論理依存の連鎖を切らない", () => {
  // 未割当タスクまで共有の空き時間で直列化すると、隠れた資源依存が生じてCCが途中で切れる。
  const plan = input([
    task("A", 6),
    task("B", 6),
    task("C", 6, { predecessors: ["A"] }),
  ]);

  plan.tasks = calculateSchedule(plan);
  plan.tasks = levelResources(plan);
  plan.tasks = calculateSchedule(plan);

  const a = plan.tasks.find((item) => item.id === "A")!;
  const b = plan.tasks.find((item) => item.id === "B")!;
  const c = plan.tasks.find((item) => item.id === "C")!;

  assert.equal(b.earlyStart?.getTime(), a.earlyStart?.getTime());
  assert.equal(c.earlyStart?.getTime(), a.earlyFinish?.getTime());
  assert.equal(c.drivingPredecessorId, "A");
  assert.equal(a.isCritical, true);
  assert.equal(b.isCritical, false);
  assert.equal(c.isCritical, true);
});

test("PBは初回から現在の経路で算定し、再計算だけでは変わらない", () => {
  const plan = input([task("X", 12), task("PB", 0, { type: "project_buffer" })]);
  const first = calculateSchedule(plan);
  assert.equal(first.find(t => t.id === "PB")?.originalBufferDuration, 6);
  assert.deepEqual(calculateSchedule({ ...plan, tasks: first }), first);
});

test("削除した先行関係を古い駆動IDで遡らない", () => {
  const result = calculateSchedule(input([
    task("A", 6, { drivingPredecessorId: null }),
    task("B", 12, { drivingPredecessorId: "A" }),
  ]));
  assert.equal(result[1].drivingPredecessorId, null);
  assert.equal(result[0].isCritical, false);
});

test("期限指定PBの時間は週末を含めない", () => {
  const plan = input([task("A", 24)]);
  plan.bufferConfig = { ...plan.bufferConfig, type: "endDate", endDate: new Date(2026, 8, 14) };
  const result = calculateSchedule(plan);
  assert.equal(calculateProjectBufferHours(result, plan.bufferConfig, 6, plan.projectStartDate), 12);
});

test("合流経路の共有先祖は枝の順序に関係なく最長経路へ含める", () => {
  for (const predecessors of [["P", "Q"], ["Q", "P"]]) {
    const tasks = [task("X", 10), task("P", 1, { predecessors: ["X"] }),
      task("Q", 9, { predecessors: ["X"] }), task("M", 1, { predecessors, slack: 100 }),
      task("C", 1, { predecessors: ["M"], isCritical: true })];
    const before = structuredClone(tasks);
    const result = insertFeedingBuffers(tasks, 50, 6);
    assert.equal(result.find(t => t.type === "feeding_buffer")?.duration, 10);
    assert.deepEqual(tasks, before);
  }
});

test("合流バッファ残量は週末を稼働時間へ変換しない", () => {
  const plan = input([task("A", 24), task("FB", 12, {
    type: "feeding_buffer", predecessors: ["A"], originalBufferDuration: 12,
    baselineEndOfFeedingBuffer: new Date(2026, 8, 15),
  })]);
  assert.equal(calculateSchedule(plan).find(t => t.id === "FB")?.duration, 12);
});

test("余裕内の非CC超過はPBを消費せず、並列の遅れを二重加算しない", () => {
  for (const durations of [[60, 6], [6, 6]]) {
    const plan = input([task("A", durations[0], { remainingDuration: durations[0] + (durations[0] === 6 ? 6 : 0) }),
      task("B", durations[1], { remainingDuration: 12 }), task("PB", 0, { type: "project_buffer" })]);
    plan.bufferConfig = { ...plan.bufferConfig, type: "hours", hours: 12 };
    const result = calculateSchedule(plan);
    assert.equal(result.find(t => t.id === "PB")?.duration, durations[0] === 60 ? 12 : 6);
  }
});

test("担当者の生産性を反映した2営業日の遅れは12hのPB消費になる", async () => {
  const { getFeverMetrics } = await import("./feverMetrics.ts");
  const plan = input([task("A", 12, { resourceId: "A", remainingDuration: 36 }), task("PB", 0, { type: "project_buffer" })]);
  plan.resources = [{ id: "A", name: "A", capacity: 6, productivity: 2 }];
  plan.bufferConfig = { ...plan.bufferConfig, type: "hours", hours: 24 };
  plan.tasks = calculateSchedule(plan);
  const metrics = getFeverMetrics(plan);
  assert.equal(metrics.consumedHours, 12);
  assert.equal(metrics.bufferConsumption, 50);
  assert.equal(metrics.remainingBuffer, 12);
  assert.equal(plan.tasks.find(t => t.id === "PB")?.duration, 12);
});

test("PBゼロで完了が遅れた場合は安全0%を返さず、JSON保存できる", async () => {
  const { getFeverMetrics } = await import("./feverMetrics.ts");
  const plan = input([task("A", 6, { remainingDuration: 12 })]);
  plan.bufferConfig = { ...plan.bufferConfig, type: "hours", hours: 0 };
  plan.tasks = calculateSchedule(plan);
  const metrics = getFeverMetrics(plan);
  assert.equal(metrics.consumedHours, 6);
  assert.equal(metrics.bufferConsumption, 100);
  assert.equal(JSON.parse(JSON.stringify(metrics)).bufferConsumption, 100);
});

test("履歴の日付でも非CCの余裕内の遅れを消費に加算しない", async () => {
  const { getFeverMetricsAtDate } = await import("./feverMetrics.ts");
  const plan = input([task("A", 60), task("B", 6)]);
  plan.bufferConfig = { ...plan.bufferConfig, type: "hours", hours: 12 };
  plan.tasks = calculateSchedule(plan);
  const metrics = getFeverMetricsAtDate(plan, [], [{ id: "s", taskId: "B", date: "2026-09-08", progress: 0, remainingDuration: 12 }], "2026-09-08");
  assert.equal(metrics.bufferConsumption, 0);
});

test("夏時間の切替週末を挟んでも稼働時間の加減算が対応する", async () => {
  const { addWorkingHoursMs, subWorkingHoursMs, getWorkingHoursDiff } = await import("./calendar.ts");
  for (const [month, day] of [[2, 6], [9, 30]]) {
    const start = new Date(2026, month, day).getTime();
    const end = addWorkingHoursMs(start, 12, 6);
    assert.equal(getWorkingHoursDiff(start, end, 6), 12);
    assert.equal(subWorkingHoursMs(end, 12, 6), start);
  }
});

test("同着の独立タスクも資源均し後は決定的な1本のチェーンを選ぶ", () => {
  const plan = input([task("B", 6, { drivingPredecessorId: null }), task("A", 6, { drivingPredecessorId: null })]);
  assert.deepEqual(calculateSchedule(plan).filter(t => t.isCritical).map(t => t.id), ["A"]);
});

test("週末だけの待ちは作業の余裕日数に含めない", () => {
  const plan = input([task("A", 30), task("C", 6, { predecessors: ["A"] })]);
  assert.equal(calculateSchedule(plan).find(t => t.id === "A")?.slack, 0);
});

test("循環した先行関係は再計算を進めずエラーを返す", () => {
  const plan = input([task("A", 6, { predecessors: ["B"] }), task("B", 6, { predecessors: ["A"] })]);
  const before = structuredClone(plan.tasks);
  assert.throws(() => calculateSchedule(plan), /先行関係が循環/);
  assert.deepEqual(plan.tasks, before);
});

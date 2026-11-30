import assert from "node:assert/strict";
import test from "node:test";
import { calculateSchedule } from "./cpm.ts";
import type { BufferConfig, Task } from "../types.ts";

const task = (id: string, overrides: Partial<Task> = {}): Task => ({
  id,
  name: id,
  duration: 8,
  status: "todo",
  type: "regular",
  predecessors: [],
  progress: 0,
  actualDuration: 0,
  remainingDuration: overrides.duration ?? 8,
  ...overrides,
});

const bufferConfig = { type: "ratio", ratio: 50, feedingBufferRatio: 50 } as BufferConfig;
// 2026-11-30 は月曜。
const projectStartDate = new Date(2026, 10, 30);
const schedule = (tasks: Task[]) => {
  const result = calculateSchedule({ tasks, resources: [], bufferConfig, workingHoursPerDay: 8, projectStartDate });
  return (id: string) => result.find((t) => t.id === id)!;
};

test("入力した終了日が見積もりより先なら、その日の終わりまで延ばし、後続もその後に始める", () => {
  // 見積もり8h（1日）の作業に、12/2（水）の終わり＝12/3 0時を終了日として入力。
  const get = schedule([
    task("a", { manualEndDate: new Date(2026, 11, 3) }),
    task("b", { predecessors: ["a"] }),
  ]);
  assert.equal(get("a").earlyStart!.getTime(), new Date(2026, 10, 30).getTime());
  assert.equal(get("a").earlyFinish!.getTime(), new Date(2026, 11, 3).getTime());
  assert.equal(get("a").baselineEarlyFinish!.getTime(), new Date(2026, 11, 3).getTime());
  assert.equal(get("b").earlyStart!.getTime(), new Date(2026, 11, 3).getTime());
  assert.equal(get("b").earlyFinish!.getTime(), new Date(2026, 11, 4).getTime());
});

test("入力した終了日に見積もりが収まらないときは、見積もりどおりの終了を保つ", () => {
  // 見積もり24h（3日）に、初日の終わりを終了日として入力。
  const get = schedule([task("a", { duration: 24, manualEndDate: new Date(2026, 11, 1) })]);
  assert.equal(get("a").earlyFinish!.getTime(), new Date(2026, 11, 3).getTime());
});

test("終了日を入力していない作業の日程は変わらない", () => {
  const get = schedule([task("a"), task("b", { predecessors: ["a"] })]);
  assert.equal(get("a").earlyFinish!.getTime(), new Date(2026, 11, 1).getTime());
  assert.equal(get("b").earlyFinish!.getTime(), new Date(2026, 11, 2).getTime());
});

test("繰り返し計算しても、延ばした終了日は動かない", () => {
  let tasks = [task("a", { manualEndDate: new Date(2026, 11, 3) }), task("b", { predecessors: ["a"] })];
  const finishes: number[] = [];
  for (let i = 0; i < 3; i++) {
    tasks = calculateSchedule({ tasks, resources: [], bufferConfig, workingHoursPerDay: 8, projectStartDate });
    finishes.push(tasks.find((t) => t.id === "b")!.earlyFinish!.getTime());
  }
  assert.deepEqual(finishes, [finishes[0], finishes[0], finishes[0]]);
});

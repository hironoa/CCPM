import assert from "node:assert/strict";
import test from "node:test";
import { calculateSchedule } from "./cpm.ts";
import {
  assertSchedulableDependencies,
  resolveLeafPredecessors,
} from "./dependencies.ts";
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

const bufferConfig = {
  type: "ratio",
  ratio: 50,
  feedingBufferRatio: 50,
} as BufferConfig;

// 再読み込みや編集のたびに再計算されるため、同じ入力を繰り返し計算しても日程が動かないことを確かめる
const scheduleRepeatedly = (tasks: Task[]) => {
  const dates = (current: Task[]) =>
    Object.fromEntries(
      current.map((t) => [t.id, [t.startDate?.getTime(), t.endDate?.getTime()]]),
    );
  let current = tasks;
  const runs: ReturnType<typeof dates>[] = [];
  for (let i = 0; i < 3; i++) {
    current = calculateSchedule({
      tasks: current,
      resources: [],
      projectStartDate: new Date(2026, 10, 27),
      workingHoursPerDay: 6,
      bufferConfig,
    });
    runs.push(dates(current));
  }
  assert.deepEqual(runs[1], runs[0]);
  assert.deepEqual(runs[2], runs[0]);
  return current;
};

const byId = (tasks: Task[], id: string) => tasks.find((t) => t.id === id)!;

test("親タスクを先行にすると、配下の全タスクの完了後に開始する", () => {
  const result = scheduleRepeatedly([
    task("P"),
    task("P1", { parentId: "P", duration: 16 }),
    task("P2", { parentId: "P" }),
    task("後続", { predecessors: ["P"] }),
  ]);

  assert.equal(
    byId(result, "後続").startDate!.getTime(),
    byId(result, "P").endDate!.getTime(),
  );
});

test("親タスクに付けた先行は、配下の全タスクに効く", () => {
  const result = scheduleRepeatedly([
    task("先行", { duration: 16 }),
    task("G", { predecessors: ["先行"] }),
    task("G1", { parentId: "G" }),
    task("GG", { parentId: "G" }),
    task("GG1", { parentId: "GG" }),
  ]);

  const finish = byId(result, "先行").endDate!.getTime();
  assert.equal(byId(result, "G1").startDate!.getTime(), finish);
  assert.equal(byId(result, "GG1").startDate!.getTime(), finish);
  assert.equal(byId(result, "G").startDate!.getTime(), finish);
});

test("自分の親を先行にした既存データでも、計算のたびに日程がずれない", () => {
  const result = scheduleRepeatedly([
    task("親"),
    task("子", { parentId: "親", predecessors: ["親"] }),
  ]);

  assert.equal(
    byId(result, "子").startDate!.getTime(),
    new Date(2026, 10, 27).getTime(),
  );
});

test("先行は子を持たないタスクどうしの関係に読み替える", () => {
  const resolved = resolveLeafPredecessors([
    task("P"),
    task("P1", { parentId: "P" }),
    task("P2", { parentId: "P" }),
    task("G", { predecessors: ["P"] }),
    task("G1", { parentId: "G", predecessors: ["x", "G", "消えたタスク"] }),
    task("x"),
  ]);

  assert.deepEqual(Object.fromEntries(resolved), {
    P1: [],
    P2: [],
    G1: ["x", "P1", "P2"],
    x: [],
  });
});

test("編集・取り込みでは親子どうしの先行指定を拒否する", () => {
  assert.throws(
    () =>
      assertSchedulableDependencies([
        task("親"),
        task("子", { parentId: "親", predecessors: ["親"] }),
      ]),
    /親子関係にあるタスクは先行に指定できません: 親 → 子/,
  );
  assert.throws(
    () =>
      assertSchedulableDependencies([
        task("親", { predecessors: ["孫"] }),
        task("子", { parentId: "親" }),
        task("孫", { parentId: "子" }),
      ]),
    /親子関係にあるタスクは先行に指定できません/,
  );
});

test("編集・取り込みでは親タスク経由の循環を拒否する", () => {
  assert.throws(
    () =>
      assertSchedulableDependencies([
        task("P", { predecessors: ["Q"] }),
        task("P1", { parentId: "P" }),
        task("Q"),
        task("Q1", { parentId: "Q", predecessors: ["P1"] }),
      ]),
    /先行関係が循環しています/,
  );
  assert.doesNotThrow(() =>
    assertSchedulableDependencies([
      task("P"),
      task("P1", { parentId: "P" }),
      task("後続", { predecessors: ["P"] }),
    ]),
  );
});

test("親タスク経由で循環する既存データは、順序を決められないので計算を拒否する", () => {
  assert.throws(
    () =>
      calculateSchedule({
        tasks: [
          task("P", { predecessors: ["Q"] }),
          task("P1", { parentId: "P" }),
          task("Q"),
          task("Q1", { parentId: "Q", predecessors: ["P1"] }),
        ],
        resources: [],
        projectStartDate: new Date(2026, 10, 27),
        workingHoursPerDay: 6,
        bufferConfig,
      }),
    /先行関係が循環しています/,
  );
});

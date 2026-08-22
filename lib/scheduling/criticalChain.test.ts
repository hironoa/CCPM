import assert from "node:assert/strict";
import test from "node:test";

import {
  extractCriticalChain,
  type ChainTask,
} from "./criticalChain.ts";

const task = (
  id: string,
  overrides: Partial<ChainTask> = {},
): ChainTask => ({
  id,
  drivingPredecessorId: null,
  finishTime: 0,
  duration: 1,
  ...overrides,
});

test("終端タスクから直列チェーンを遡って開始順に返す", () => {
  const chain = extractCriticalChain([
    task("design", { finishTime: 10, duration: 2 }),
    task("build", {
      drivingPredecessorId: "design",
      finishTime: 20,
      duration: 3,
    }),
    task("test", {
      drivingPredecessorId: "build",
      finishTime: 30,
      duration: 1,
    }),
  ]);

  assert.deepEqual(chain, ["design", "build", "test"]);
});

test("finishTimeが大きい枝を終端として選ぶ", () => {
  const chain = extractCriticalChain([
    task("early-root", { finishTime: 10, duration: 8 }),
    task("early-terminal", {
      drivingPredecessorId: "early-root",
      finishTime: 50,
      duration: 8,
    }),
    task("late-root", { finishTime: 20, duration: 1 }),
    task("late-terminal", {
      drivingPredecessorId: "late-root",
      finishTime: 60,
      duration: 1,
    }),
  ]);

  assert.deepEqual(chain, ["late-root", "late-terminal"]);
});

test("finishTimeが同じなら合計durationが大きい枝を選ぶ", () => {
  const chain = extractCriticalChain([
    task("short-root", { finishTime: 10, duration: 2 }),
    task("short-terminal", {
      drivingPredecessorId: "short-root",
      finishTime: 100,
      duration: 3,
    }),
    task("long-root", { finishTime: 10, duration: 7 }),
    task("long-terminal", {
      drivingPredecessorId: "long-root",
      finishTime: 100,
      duration: 4,
    }),
  ]);

  assert.deepEqual(chain, ["long-root", "long-terminal"]);
});

test("finishTimeと合計durationが同じなら終端IDの昇順で選ぶ", () => {
  const chain = extractCriticalChain([
    task("z-root", { finishTime: 10, duration: 3 }),
    task("z-terminal", {
      drivingPredecessorId: "z-root",
      finishTime: 100,
      duration: 5,
    }),
    task("a-root", { finishTime: 10, duration: 3 }),
    task("a-terminal", {
      drivingPredecessorId: "a-root",
      finishTime: 100,
      duration: 5,
    }),
  ]);

  assert.deepEqual(chain, ["a-root", "a-terminal"]);
});

test("drivingPredecessorIdがnullならそこで遡りを止める", () => {
  const chain = extractCriticalChain([
    task("unrelated", { finishTime: 50 }),
    task("pinned-terminal", {
      drivingPredecessorId: null,
      finishTime: 100,
    }),
  ]);

  assert.deepEqual(chain, ["pinned-terminal"]);
});

test("存在しないdrivingPredecessorIdは例外にせずそこで遡りを止める", () => {
  let chain: string[] = [];

  assert.doesNotThrow(() => {
    chain = extractCriticalChain([
      task("terminal", {
        drivingPredecessorId: "missing-task",
        finishTime: 100,
      }),
    ]);
  });

  assert.deepEqual(chain, ["terminal"]);
});

test("drivingPredecessorIdの循環は無限ループせず検出済みのIDで止める", () => {
  let chain: string[] = [];

  assert.doesNotThrow(() => {
    chain = extractCriticalChain([
      task("a", { drivingPredecessorId: "b", finishTime: 100 }),
      task("b", { drivingPredecessorId: "c", finishTime: 20 }),
      task("c", { drivingPredecessorId: "a", finishTime: 30 }),
    ]);
  });

  assert.deepEqual(chain, ["c", "b", "a"]);
});

test("空配列は空のクリティカルチェーンを返す", () => {
  assert.deepEqual(extractCriticalChain([]), []);
});

test("入力配列と入力タスクを変更しない", () => {
  const firstTask = task("first", { finishTime: 10, duration: 2 });
  const terminalTask = task("terminal", {
    drivingPredecessorId: "first",
    finishTime: 20,
    duration: 3,
  });
  const tasks = [firstTask, terminalTask];
  const before = tasks.map((item) => ({ ...item }));

  assert.deepEqual(extractCriticalChain(tasks), ["first", "terminal"]);
  assert.deepEqual(tasks, before);
  assert.equal(tasks[0], firstTask);
  assert.equal(tasks[1], terminalTask);
});

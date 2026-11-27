import assert from "node:assert/strict";
import test from "node:test";
import { useStore } from "./store.ts";
import type { Task } from "./types.ts";

const createTask = (id: string, overrides: Partial<Task> = {}): Task => ({
  id,
  name: id,
  duration: 8,
  status: "todo",
  type: "regular",
  predecessors: [],
  progress: 0,
  ...overrides,
});

// Pの先行がQ、Q1の先行がP1。Q1をQの配下へ入れると P1 → Q1 → P1 の循環になる。
const createTasks = (): Task[] => [
  createTask("P", { predecessors: ["Q"] }),
  createTask("P1", { parentId: "P" }),
  createTask("Q"),
  createTask("Q1", { predecessors: ["P1"] }),
  createTask("other"),
];

const snapshot = () =>
  useStore.getState().tasks.map((task) => [task.id, task.parentId]);

const expected = [
  ["P", undefined],
  ["P1", "P"],
  ["Q", undefined],
  ["Q1", undefined],
  ["other", undefined],
];

test("循環ができる複数タスクの移動は、元のタスクを書き換えずに中止する", () => {
  const tasks = createTasks();
  useStore.setState({ tasks });

  useStore.getState().reorderTasksMulti(["Q1", "other"], "Q", "inside");

  assert.deepEqual(snapshot(), expected);
  assert.equal(tasks.find((task) => task.id === "Q1")!.parentId, undefined);
  assert.equal(tasks.find((task) => task.id === "other")!.parentId, undefined);
});

test("循環ができる単一タスクの移動とインデントは中止する", () => {
  useStore.setState({ tasks: createTasks() });

  useStore.getState().reorderTask("Q1", "Q", "inside");
  assert.deepEqual(snapshot(), expected);

  useStore.getState().updateTask("Q1", { parentId: "Q" });
  assert.deepEqual(snapshot(), expected);
});

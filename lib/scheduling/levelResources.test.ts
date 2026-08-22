import assert from "node:assert/strict";
import test from "node:test";

import type { BufferConfig, Resource, Task } from "../types.ts";
import { levelResources } from "./levelResources.ts";
import type { ScheduleInput } from "./types.ts";

const projectStartDate = new Date(2026, 0, 5);

const bufferConfig: BufferConfig = {
  type: "ratio",
  ratio: 50,
  hours: 0,
  endDate: null,
  feedingBufferRatio: 50,
  feedingBufferMode: "task",
};

const resources: Resource[] = ["resource-a", "resource-b", "resource-c"].map(
  (id) => ({
    id,
    name: id,
    capacity: 8,
  }),
);

const task = (id: string, overrides: Partial<Task> = {}): Task => ({
  id,
  name: id,
  duration: 8,
  status: "todo",
  type: "regular",
  predecessors: [],
  resourceId: "resource-a",
  progress: 0,
  ...overrides,
});

const level = (tasks: Task[]): Task[] => {
  const input: ScheduleInput = {
    tasks,
    resources,
    projectStartDate,
    workingHoursPerDay: 8,
    bufferConfig,
  };

  return levelResources(input);
};

test("論理依存だけで開始時刻が決まる場合はその先行タスクを記録する", () => {
  const scheduled = level([
    task("predecessor", { resourceId: "resource-a" }),
    task("successor", {
      resourceId: "resource-b",
      predecessors: ["predecessor"],
    }),
  ]);

  assert.equal(
    scheduled.find((item) => item.id === "successor")?.drivingPredecessorId,
    "predecessor",
  );
});

test("資源の空き待ちで開始時刻が決まる場合は同じ担当者の直前タスクを記録する", () => {
  const scheduled = level([
    task("first", { resourceId: "resource-a" }),
    task("second", { resourceId: "resource-a" }),
  ]);

  assert.equal(
    scheduled.find((item) => item.id === "second")?.drivingPredecessorId,
    "first",
  );
});

test("プロジェクト開始に張り付くタスクはnullを記録する", () => {
  const scheduled = level([task("first", { resourceId: "resource-a" })]);

  assert.equal(
    scheduled.find((item) => item.id === "first")?.drivingPredecessorId,
    null,
  );
});

test("同着では同じ担当者の先行タスクを優先する", () => {
  const scheduled = level([
    task("a-logical", { resourceId: "resource-b" }),
    task("b-resource", { resourceId: "resource-a" }),
    task("target", {
      resourceId: "resource-a",
      predecessors: ["a-logical"],
    }),
  ]);

  const target = scheduled.find((item) => item.id === "target");
  assert.deepEqual(target?.resourcePredecessors, ["b-resource"]);
  assert.equal(target?.drivingPredecessorId, "b-resource");
});

test("同着で同じ担当者の先行がない場合はタスクID昇順で記録する", () => {
  const scheduled = level([
    task("a-predecessor", { resourceId: "resource-a" }),
    task("b-predecessor", { resourceId: "resource-b" }),
    task("target", {
      resourceId: "resource-c",
      predecessors: ["b-predecessor", "a-predecessor"],
    }),
  ]);

  assert.equal(
    scheduled.find((item) => item.id === "target")?.drivingPredecessorId,
    "a-predecessor",
  );
});

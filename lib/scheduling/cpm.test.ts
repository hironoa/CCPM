import assert from "node:assert/strict";
import test from "node:test";

import type { BufferConfig, Resource, Task } from "../types.ts";
import { calculateSchedule } from "./cpm.ts";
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

const resources: Resource[] = [
  {
    id: "resource-a",
    name: "resource-a",
    capacity: 8,
  },
];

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

const calculate = (
  tasks: Task[],
  overrides: Partial<Omit<ScheduleInput, "tasks">> = {},
): Task[] => {
  const input: ScheduleInput = {
    tasks,
    resources,
    projectStartDate,
    workingHoursPerDay: 8,
    bufferConfig,
    ...overrides,
  };

  return calculateSchedule(input);
};

const taskById = (tasks: Task[], id: string): Task => {
  const found = tasks.find((item) => item.id === id);
  if (!found) throw new Error(`Task not found: ${id}`);
  return found;
};

test("駆動先行タスクの記録があるとき、isCriticalがチェーン上のタスクだけtrueになる", () => {
  const scheduled = calculate([
    task("chain-start", { drivingPredecessorId: null }),
    task("chain-middle", {
      predecessors: ["chain-start"],
      drivingPredecessorId: "chain-start",
    }),
    task("chain-end", {
      predecessors: ["chain-middle"],
      drivingPredecessorId: "chain-middle",
    }),
    task("zero-slack-unrelated", {
      manualStartDate: new Date(2026, 0, 7),
      drivingPredecessorId: null,
    }),
  ]);

  assert.equal(taskById(scheduled, "chain-start").isCritical, true);
  assert.equal(taskById(scheduled, "chain-middle").isCritical, true);
  assert.equal(taskById(scheduled, "chain-end").isCritical, true);
  assert.equal(taskById(scheduled, "zero-slack-unrelated").isCritical, false);
  assert.ok((taskById(scheduled, "zero-slack-unrelated").slack ?? 0) <= 0);
});

test("駆動先行タスクの記録が無いとき、従来どおりslack <= 0で判定される", () => {
  const scheduled = calculate([
    task("critical-start"),
    task("critical-end", { predecessors: ["critical-start"] }),
    task("zero-slack-unrelated", {
      manualStartDate: new Date(2026, 0, 6),
    }),
    task("has-slack"),
  ]);

  assert.equal(taskById(scheduled, "critical-start").isCritical, true);
  assert.equal(taskById(scheduled, "critical-end").isCritical, true);
  assert.equal(taskById(scheduled, "zero-slack-unrelated").isCritical, true);
  assert.equal(taskById(scheduled, "has-slack").isCritical, false);

  scheduled.forEach((scheduledTask) => {
    assert.equal(
      scheduledTask.isCritical,
      (scheduledTask.slack ?? 0) <= 0,
    );
  });
});

test("チェーン由来のとき、子がチェーン上にある親タスクがtrueになる", () => {
  const scheduled = calculate([
    task("chain-parent"),
    task("non-chain-parent"),
    task("chain-start", {
      parentId: "chain-parent",
      drivingPredecessorId: null,
    }),
    task("chain-end", {
      parentId: "chain-parent",
      predecessors: ["chain-start"],
      drivingPredecessorId: "chain-start",
    }),
    task("zero-slack-unrelated", {
      parentId: "non-chain-parent",
      manualStartDate: new Date(2026, 0, 6),
      drivingPredecessorId: null,
    }),
  ]);

  assert.equal(taskById(scheduled, "chain-parent").isCritical, true);
  assert.equal(taskById(scheduled, "non-chain-parent").isCritical, false);
});

test("バッファタスクがチェーンの判定対象に含まれない", () => {
  const projectBufferScheduled = calculate(
    [
      task("chain-start", { drivingPredecessorId: null }),
      task("chain-end", {
        predecessors: ["chain-start"],
        drivingPredecessorId: "chain-start",
      }),
      task("project-buffer", {
        type: "project_buffer",
        drivingPredecessorId: "chain-end",
      }),
    ],
    {
      bufferConfig: {
        ...bufferConfig,
        type: "hours",
        hours: 8,
      },
    },
  );

  assert.equal(taskById(projectBufferScheduled, "chain-start").isCritical, true);
  assert.equal(taskById(projectBufferScheduled, "chain-end").isCritical, true);
  assert.equal(
    taskById(projectBufferScheduled, "project-buffer").isCritical,
    false,
  );

  const feedingBufferScheduled = calculate([
    task("chain-start", { drivingPredecessorId: null }),
    task("chain-end", {
      predecessors: ["chain-start"],
      drivingPredecessorId: "chain-start",
    }),
    task("feeding-buffer", {
      type: "feeding_buffer",
      predecessors: ["chain-end"],
      drivingPredecessorId: "chain-end",
      originalBufferDuration: 8,
    }),
  ]);

  assert.equal(taskById(feedingBufferScheduled, "chain-start").isCritical, true);
  assert.equal(taskById(feedingBufferScheduled, "chain-end").isCritical, true);
  assert.equal(
    taskById(feedingBufferScheduled, "feeding-buffer").isCritical,
    false,
  );
});

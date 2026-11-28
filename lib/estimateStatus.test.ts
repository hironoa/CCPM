import assert from "node:assert/strict";
import test from "node:test";
import { getEstimateStatus, isTaskUnestimated, removeParentEstimateFlags } from "./estimateStatus.ts";
import type { Task } from "./types.ts";

const task = (id: string, updates: Partial<Task> = {}): Task => ({
  id, name: id, duration: 8, type: "regular", status: "todo", predecessors: [], progress: 0, ...updates,
});

test("印が無い旧タスクとfalseは見積もり済み", () => {
  assert.equal(isTaskUnestimated(task("old")), false);
  assert.equal(isTaskUnestimated(task("false", { isUnestimated: false })), false);
  assert.equal(getEstimateStatus([task("old")]).unestimatedCount, 0);
});
test("末端のみを数え、各祖先へ件数を集計し、バッファは除外する", () => {
  const tasks = [task("root", { isUnestimated: true }), task("parent", { parentId: "root" }),
    task("a", { parentId: "parent", isUnestimated: true }), task("b", { parentId: "root", isUnestimated: true }),
    task("c"), task("pb", { type: "project_buffer", isUnestimated: true }),
    task("fb", { parentId: "parent", type: "feeding_buffer", isUnestimated: true })];
  const result = getEstimateStatus(tasks);
  assert.equal(result.totalCount, 3);
  assert.equal(result.unestimatedCount, 2);
  assert.equal(result.descendantCounts.get("root"), 2);
  assert.equal(result.descendantCounts.get("parent"), 1);
  assert.equal(result.estimatedRatio, 1 / 3);
  assert.equal(isTaskUnestimated(tasks[5]), false);
});
test("空の計画は見積もり済み割合1、循環する親参照でも停止する", () => {
  assert.equal(getEstimateStatus([]).estimatedRatio, 1);
  const result = getEstimateStatus([task("p", { parentId: "q" }), task("q", { parentId: "p" }), task("a", { parentId: "p", isUnestimated: true })]);
  assert.equal(result.descendantCounts.get("p"), 1);
});
test("親の印を削除し入力と時間は変えない", () => {
  const tasks = [task("p", { isUnestimated: true }), task("a", { parentId: "p", isUnestimated: true })];
  const result = removeParentEstimateFlags(tasks);
  assert.equal(Object.hasOwn(result[0], "isUnestimated"), false);
  assert.equal(result[1], tasks[1]);
  assert.equal(result[0].duration, 8);
  assert.equal(tasks[0].isUnestimated, true);
});

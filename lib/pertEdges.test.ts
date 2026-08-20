import assert from "node:assert/strict";
import test from "node:test";

import {
  buildPertDependencyEdges,
  type PertTaskForDependencyEdges,
} from "./pertEdges.ts";

const task = (
  id: string,
  overrides: Partial<PertTaskForDependencyEdges> = {},
): PertTaskForDependencyEdges => ({
  id,
  predecessors: [],
  resourcePredecessors: [],
  isCritical: false,
  ...overrides,
});

test("資源依存はクリティカルチェーン用の破線かつ読み取り専用エッジになる", () => {
  const edges = buildPertDependencyEdges([
    task("task-a", { isCritical: true }),
    task("task-b", {
      isCritical: true,
      resourcePredecessors: ["task-a"],
    }),
  ]);

  assert.deepEqual(edges, [
    {
      id: "e-res-task-a-task-b",
      source: "task-a",
      target: "task-b",
      isResourceEdge: true,
      deletable: false,
      style: {
        stroke: "#ef4444",
        strokeWidth: 3,
        strokeDasharray: "8 4",
      },
    },
  ]);
});

test("同じタスク対の論理依存と資源依存は別IDのエッジとして共存する", () => {
  const edges = buildPertDependencyEdges([
    task("task-a"),
    task("task-b", {
      predecessors: ["task-a"],
      resourcePredecessors: ["task-a"],
    }),
  ]);

  assert.deepEqual(edges, [
    {
      id: "e-task-a-task-b",
      source: "task-a",
      target: "task-b",
      isResourceEdge: false,
      deletable: true,
      style: {
        stroke: "#94a3b8",
        strokeWidth: 2,
      },
    },
    {
      id: "e-res-task-a-task-b",
      source: "task-a",
      target: "task-b",
      isResourceEdge: true,
      deletable: false,
      style: {
        stroke: "#94a3b8",
        strokeWidth: 2,
        strokeDasharray: "8 4",
      },
    },
  ]);
});

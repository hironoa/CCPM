import type { Task } from "./store.ts";

export type PertTaskForDependencyEdges = Pick<
  Task,
  "id" | "predecessors" | "resourcePredecessors" | "isCritical"
>;

export interface PertDependencyEdge {
  id: string;
  source: string;
  target: string;
  isResourceEdge: boolean;
  deletable: boolean;
  style: {
    stroke: string;
    strokeWidth: number;
    strokeDasharray?: string;
  };
}

/**
 * 資源依存は描画するが、作業の構造を決める dagre レイアウトには含めない。
 */
export const getPertLayoutEdges = <TEdge extends { data?: unknown }>(
  edges: readonly TEdge[],
): TEdge[] =>
  edges.filter((edge) => {
    const edgeData = edge.data;
    return !(
      typeof edgeData === "object" &&
      edgeData !== null &&
      "isResourceEdge" in edgeData &&
      edgeData.isResourceEdge === true
    );
  });

const createPertDependencyEdge = (
  predecessor: PertTaskForDependencyEdges,
  task: PertTaskForDependencyEdges,
  isResourceEdge: boolean,
): PertDependencyEdge => {
  const isCriticalEdge = Boolean(predecessor.isCritical && task.isCritical);

  return {
    id: isResourceEdge
      ? `e-res-${predecessor.id}-${task.id}`
      : `e-${predecessor.id}-${task.id}`,
    source: predecessor.id,
    target: task.id,
    isResourceEdge,
    deletable: !isResourceEdge,
    style: {
      stroke: isCriticalEdge ? "#ef4444" : "#94a3b8",
      strokeWidth: isCriticalEdge ? 3 : 2,
      ...(isResourceEdge ? { strokeDasharray: "8 4" } : {}),
    },
  };
};

export const buildPertDependencyEdges = (
  leafTasks: PertTaskForDependencyEdges[],
): PertDependencyEdge[] => {
  const leafTaskIds = new Set(leafTasks.map((task) => task.id));
  const tasksById = new Map(leafTasks.map((task) => [task.id, task]));

  return leafTasks.flatMap((task) => {
    const createEdges = (predecessorIds: string[], isResourceEdge: boolean) =>
      predecessorIds
        .filter((predecessorId) => leafTaskIds.has(predecessorId))
        .map((predecessorId) =>
          createPertDependencyEdge(
            tasksById.get(predecessorId)!,
            task,
            isResourceEdge,
          ),
        );

    return [
      ...createEdges(task.predecessors, false),
      ...createEdges(task.resourcePredecessors ?? [], true),
    ];
  });
};

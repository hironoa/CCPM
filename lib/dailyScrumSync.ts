import { getParentTaskIds } from "./taskHierarchy.ts";

export interface DailyScrumSyncTask {
  id: string;
  parentId?: string;
  resourceId?: string;
  status: "todo" | "in_progress" | "on_hold" | "done";
  type: "regular" | "project_buffer" | "feeding_buffer";
}

export interface DailyScrumSyncRecord {
  date: string;
  resourcePlans: Record<string, {
    planTaskIds?: string[];
    plannedTaskIds: string[];
    blockedTaskIds: string[];
  }>;
  goals: Record<string, string>;
}

const arraysEqual = (left: string[], right: string[]) => (
  left.length === right.length && left.every((value, index) => value === right[index])
);

export const syncDailyScrumRecord = <T extends DailyScrumSyncRecord>(
  record: T,
  tasks: DailyScrumSyncTask[],
  resourceIds: string[],
): { record: T; changed: boolean } => {
  const nextResourcePlans = { ...record.resourcePlans };
  const parentIds = getParentTaskIds(tasks);
  const taskById = new Map(tasks.map(task => [task.id, task]));
  const targetResourceIds = new Set([
    ...resourceIds,
    ...Object.keys(record.resourcePlans),
  ]);
  let changed = false;

  targetResourceIds.forEach(resourceId => {
    const plan = record.resourcePlans[resourceId] || {
      plannedTaskIds: [],
      blockedTaskIds: [],
    };
    const assignedOnHoldTaskIds = tasks.filter(task => (
      !parentIds.has(task.id) &&
      task.resourceId === resourceId &&
      task.type === "regular" &&
      task.status === "on_hold"
    )).map(task => task.id);

    const plannedTaskIds = plan.plannedTaskIds.filter(taskId => (
      !parentIds.has(taskId) &&
      taskById.get(taskId)?.type === "regular" &&
      taskById.get(taskId)?.status !== "done" &&
      taskById.get(taskId)?.status !== "on_hold"
    ));
    const blockedTaskIds = [
      ...plan.blockedTaskIds.filter(taskId => (
        !parentIds.has(taskId) &&
        taskById.get(taskId)?.type === "regular" &&
        taskById.get(taskId)?.status === "on_hold"
      )),
      ...assignedOnHoldTaskIds.filter(taskId => !plan.blockedTaskIds.includes(taskId)),
    ];

    if (
      !arraysEqual(plan.plannedTaskIds, plannedTaskIds) ||
      !arraysEqual(plan.blockedTaskIds, blockedTaskIds)
    ) {
      nextResourcePlans[resourceId] = { ...plan, plannedTaskIds, blockedTaskIds };
      changed = true;
    }
  });

  if (!changed) return { record, changed: false };

  return {
    record: { ...record, resourcePlans: nextResourcePlans },
    changed: true,
  };
};

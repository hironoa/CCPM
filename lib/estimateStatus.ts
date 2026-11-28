import type { Task } from "./types.ts";

/** 親かどうかは呼び出し側で階層から判定する。 */
export const isTaskUnestimated = (task: Task): boolean =>
  task.type === "regular" && task.isUnestimated === true;

/** バッファと親を除いた件数。割合は 0〜1、対象が無い場合は1。 */
export const getEstimateStatus = (tasks: readonly Task[]) => {
  const byId = new Map(tasks.map((task) => [task.id, task]));
  const parentIds = new Set(tasks.map((task) => task.parentId).filter(Boolean));
  const leafTasks = tasks.filter((task) => task.type === "regular" && !parentIds.has(task.id));
  const unestimatedTasks = leafTasks.filter(isTaskUnestimated);
  const descendantCounts = new Map<string, number>();
  for (const task of unestimatedTasks) {
    const seen = new Set<string>([task.id]);
    let parentId = task.parentId;
    while (parentId && !seen.has(parentId)) {
      seen.add(parentId);
      descendantCounts.set(parentId, (descendantCounts.get(parentId) ?? 0) + 1);
      parentId = byId.get(parentId)?.parentId;
    }
  }
  return {
    totalCount: leafTasks.length,
    unestimatedCount: unestimatedTasks.length,
    descendantCounts,
    estimatedRatio: leafTasks.length ? (leafTasks.length - unestimatedTasks.length) / leafTasks.length : 1,
  };
};

/** 階層変更で末端が親になった場合にも、親自身の印を取り除く。 */
export const removeParentEstimateFlags = (tasks: Task[]): Task[] => {
  const parentIds = new Set(tasks.map((task) => task.parentId));
  return tasks.map((task) => {
    if (!parentIds.has(task.id) || !("isUnestimated" in task)) return task;
    const next = { ...task };
    delete next.isUnestimated;
    return next;
  });
};

import type { Task } from "./types.ts";

/** 操作前の階層で、選択された祖先を持たない行だけを選択順に返す。 */
export const selectTopmostTasks = <T extends Pick<Task, "id" | "parentId">>(
  tasks: readonly T[],
  selectedIds: readonly string[],
): T[] => {
  const byId = new Map(tasks.map((task) => [task.id, task]));
  const selected = new Set(selectedIds);
  return [...selected].flatMap((id) => {
    const task = byId.get(id);
    if (!task) return [];
    const visited = new Set([id]);
    let parentId = task.parentId;
    while (parentId && !visited.has(parentId)) {
      visited.add(parentId);
      const parent = byId.get(parentId);
      if (!parent) break;
      if (selected.has(parentId)) return [];
      parentId = parent.parentId;
    }
    return [task];
  });
};

/** 子を持つタスクの ID。全タスクから1回だけ作り、末端判定に使う。 */
export const getParentTaskIds = (tasks: readonly { parentId?: string }[]): Set<string> => {
  const parentIds = new Set<string>();
  for (const task of tasks) {
    if (task.parentId) parentIds.add(task.parentId);
  }
  return parentIds;
};

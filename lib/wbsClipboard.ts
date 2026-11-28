import { TASK_STATUS_LABEL } from "./taskStatus.ts";
import type { Task, TaskStatus } from "./types.ts";

interface AssigneeResource {
  id: string;
  name: string;
}

const taskStatusByLabel = new Map<string, TaskStatus>(
  (Object.keys(TASK_STATUS_LABEL) as TaskStatus[]).map((status) => [
    TASK_STATUS_LABEL[status],
    status,
  ]),
);

export const resolveAssigneePaste = (
  value: string,
  resources: AssigneeResource[],
): string | undefined | null => {
  if (value === "" || value === "未割当") return undefined;
  return resources.find((resource) => resource.name === value)?.id ?? null;
};

export const resolveStatusPaste = (value: string): TaskStatus | null =>
  taskStatusByLabel.get(value.trim()) ?? null;

export const resolveProgressForStatus = (
  status: TaskStatus,
  currentProgress: number,
): number => {
  if (status === "done") return 100;
  if (status === "todo") return 0;
  if (status === "on_hold") return currentProgress;
  return currentProgress === 100 || currentProgress === 0
    ? 50
    : currentProgress;
};

/** Deleteで空にできる列だけの更新を作る。 */
export const getWbsClearUpdates = (
  columns: readonly string[],
  task: Pick<Task, "duration" | "actualDuration">,
  overrides: Partial<Pick<Task, "duration" | "actualDuration">> = {},
): Partial<Task> => {
  const updates: Partial<Task> = {};
  for (const column of columns) {
    switch (column) {
      case "predecessors": updates.predecessors = []; break;
      case "assignee": updates.resourceId = undefined; break;
      case "startDate": updates.manualStartDate = undefined; break;
      case "endDate": updates.manualEndDate = undefined; break;
      // 未設定は状態ログと食い違うため、既定値の数値へ戻す。
      case "remainingDuration": updates.remainingDuration = Math.max(0, (overrides.duration ?? task.duration) - (overrides.actualDuration ?? task.actualDuration ?? 0)); break;
    }
  }
  return updates;
};

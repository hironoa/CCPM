import { TASK_STATUS_LABEL } from "./taskStatus.ts";
import type { TaskStatus } from "./types.ts";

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

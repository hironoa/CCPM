import { getActualDates } from "./actualDates.ts";
import type { DailyLog, TaskStatusLog, Resource, Task } from "./types.ts";

export const TASK_TSV_HEADER = [
  "No",
  "タスク名",
  "予定(h)",
  "実績(h)",
  "親No",
  "先行No",
  "担当者",
  "実績開始日",
  "実績終了日",
] as const;

const sanitizeTsvCell = (value: string | number): string =>
  String(value).replace(/[\t\r\n]+/g, " ");

const pad = (value: number): string => String(value).padStart(2, "0");

const sanitizeProjectName = (projectName: string): string =>
  projectName.replace(/[\\/:*?"<>|\u0000-\u001F\u007F]/g, "").trim() || "project";

export const buildTaskTsv = (
  tasks: Task[],
  resources: Resource[],
  dailyLogs: DailyLog[] = [],
  taskStatusLogs: TaskStatusLog[] = [],
): string => {
  const exportedTasks = tasks.filter((task) => task.type === "regular");
  const taskNumberById = new Map(
    exportedTasks.map((task, index) => [task.id, index + 1]),
  );

  const rows = exportedTasks.map((task, index) => {
    const parentNumber = task.parentId
      ? taskNumberById.get(task.parentId)
      : undefined;
    const predecessorNumbers = task.predecessors
      .map((predecessorId) => taskNumberById.get(predecessorId))
      .filter((number): number is number => number !== undefined)
      .join(",");
    const resourceName = task.resourceId
      ? resources.find((resource) => resource.id === task.resourceId)?.name ?? ""
      : "";

    const actualDates = getActualDates(task, tasks, dailyLogs, taskStatusLogs);
    return [
      index + 1,
      task.name,
      task.duration,
      task.actualDuration ?? 0,
      parentNumber ?? "",
      predecessorNumbers,
      resourceName,
      actualDates.startDate ?? "",
      actualDates.endDate ?? "",
    ]
      .map(sanitizeTsvCell)
      .join("\t");
  });

  return [TASK_TSV_HEADER.join("\t"), ...rows].join("\n");
};

export const buildTaskTsvFileName = (projectName: string, now: Date): string => {
  const date = [
    now.getFullYear(),
    pad(now.getMonth() + 1),
    pad(now.getDate()),
  ].join("");
  const time = [pad(now.getHours()), pad(now.getMinutes())].join("");

  return `ccpm-tasks-${sanitizeProjectName(projectName)}-${date}-${time}.tsv`;
};

import { parseLocalDate, toLocalDateStr } from "./todayTasks.ts";
import type { DailyLog, Task, TaskStatusLog } from "./types.ts";

export interface ActualDates {
  startDate?: string;
  endDate?: string;
  startOverridden: boolean;
  endOverridden: boolean;
}

/** 自動値は保存せず、現在のログと末端の状態から求める。 */
export function getActualDates(
  task: Task,
  tasks: readonly Task[],
  dailyLogs: readonly DailyLog[],
  taskStatusLogs: readonly TaskStatusLog[],
): ActualDates {
  const empty: ActualDates = { startOverridden: false, endOverridden: false };
  if (task.type !== "regular") return empty;
  const children = tasks.filter(child => child.parentId === task.id);
  if (children.length) {
    const leaves: Task[] = [];
    const visited = new Set([task.id]);
    const visit = (child: Task) => {
      if (visited.has(child.id) || child.type !== "regular") return;
      visited.add(child.id);
      const nested = tasks.filter(item => item.parentId === child.id);
      if (nested.length) nested.forEach(visit);
      else leaves.push(child);
    };
    children.forEach(visit);
    const dates = leaves.map(leaf => getActualDates(leaf, [], dailyLogs, taskStatusLogs));
    const starts = dates.flatMap(date => date.startDate ? [date.startDate] : []).sort();
    const ends = dates.flatMap(date => date.endDate ? [date.endDate] : []).sort();
    return { ...empty, startDate: starts[0],
      endDate: leaves.length > 0 && leaves.every(leaf => leaf.status === "done") && ends.length === leaves.length
        ? ends.at(-1) : undefined };
  }
  const work = dailyLogs.filter(log => log.taskId === task.id && log.hours > 0).map(log => log.date).sort();
  const statuses = taskStatusLogs.filter(log => log.taskId === task.id).sort((a, b) => a.date.localeCompare(b.date));
  const starts = [...work, ...statuses.filter(log => log.progress > 0).map(log => log.date)].sort();
  const complete = (log: TaskStatusLog) => log.progress === 100 && log.remainingDuration === 0;
  let endDate: string | undefined;
  if (statuses.length && complete(statuses[statuses.length - 1])) {
    let index = statuses.length - 1;
    while (index > 0 && complete(statuses[index - 1])) index--;
    endDate = statuses[index].date;
  } else if (!statuses.some(complete)) endDate = dailyLogs.filter(log => log.taskId === task.id).map(log => log.date).sort().at(-1);
  return {
    startDate: task.actualStartDate ?? starts[0],
    endDate: task.status === "done" ? task.actualEndDate ?? endDate : undefined,
    startOverridden: task.actualStartDate !== undefined,
    endOverridden: task.status === "done" && task.actualEndDate !== undefined,
  };
}

/** 完了の取り消しだけを扱い、Undo・版の復元は呼び出し側で除外する。 */
export function clearReopenedActualEnd(previous: Task | undefined, next: Task): Task {
  if (previous?.status !== "done" || next.status === "done" || next.actualEndDate === undefined) return next;
  const result = { ...next };
  delete result.actualEndDate;
  return result;
}

export const isValidActualDate = (value: string): boolean =>
  /^\d{4}-\d{2}-\d{2}$/.test(value) && toLocalDateStr(parseLocalDate(value)) === value;

/** 作成・更新共通。無効な入力は無視し、前後関係は自動値も含めて判定する。 */
export function validateActualDateUpdates(
  task: Task, updates: Partial<Task>, tasks: readonly Task[],
  dailyLogs: readonly DailyLog[] = [], taskStatusLogs: readonly TaskStatusLog[] = [],
): Partial<Pick<Task, "actualStartDate" | "actualEndDate">> {
  const dates: Partial<Pick<Task, "actualStartDate" | "actualEndDate">> = {};
  if (task.type !== "regular" || tasks.some(item => item.parentId === task.id)) return dates;
  for (const field of ["actualStartDate", "actualEndDate"] as const) {
    if (!(field in updates) || field === "actualEndDate" && task.status !== "done") continue;
    const value = updates[field];
    if (value === undefined || isValidActualDate(value)) dates[field] = value;
  }
  const effective = getActualDates({ ...task, ...dates }, tasks, dailyLogs, taskStatusLogs);
  if (effective.startDate && effective.endDate && effective.startDate > effective.endDate) return {};
  return dates;
}

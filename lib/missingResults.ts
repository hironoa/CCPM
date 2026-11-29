import { isWorkingDay } from "./scheduling/calendar.ts";
import { parseLocalDate, toLocalDateStr } from "./todayTasks.ts";
import { monthRange } from "./workHours.ts";
import type { DailyLog, NonTaskLog, Task } from "./types.ts";

export const missingResultDates = (input: {
  resourceId: string; today: string; projectStartDate: Date | null | undefined;
  tasks: Task[]; dailyLogs: DailyLog[]; nonTaskLogs: NonTaskLog[];
}): string[] => {
  const { resourceId, today, projectStartDate, tasks, dailyLogs, nonTaskLogs } = input;
  const owners = new Map(tasks.map(task => [task.id, task.resourceId]));
  const dates = [
    ...dailyLogs.filter(log => (log.resourceId ?? owners.get(log.taskId)) === resourceId),
    ...nonTaskLogs.filter(log => log.resourceId === resourceId),
  ].map(log => log.date).sort();
  if (!dates.length) return [];
  const start = [monthRange(today).start, dates[0], ...(projectStartDate ? [toLocalDateStr(projectStartDate)] : [])].sort().at(-1)!;
  const recorded = new Set(dates);
  const missing: string[] = [];
  const day = parseLocalDate(start);
  for (let date = toLocalDateStr(day); date < today; day.setDate(day.getDate() + 1), date = toLocalDateStr(day)) {
    if (isWorkingDay(day) && !recorded.has(date)) missing.push(date);
  }
  return missing;
};

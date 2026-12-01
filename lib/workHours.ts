import { roundWorkHours, sumWorkHours } from "./workHoursMath.ts";
import { isWorkingDay } from "./scheduling/calendar.ts";
import { parseLocalDate, toLocalDateStr } from "./todayTasks.ts";
import type { DailyLog, NonTaskLog, Resource, Task } from "./types.ts";

export const monthRange = (date: string): { start: string; end: string } => {
  const day = parseLocalDate(date);
  return { start: toLocalDateStr(new Date(day.getFullYear(), day.getMonth(), 1)),
    end: toLocalDateStr(new Date(day.getFullYear(), day.getMonth() + 1, 0)) };
};

export const workedHoursOn = (
  resourceId: string, date: string, tasks: Task[], dailyLogs: DailyLog[], nonTaskLogs: NonTaskLog[],
): number => {
  const owners = new Map(tasks.map(task => [task.id, task.resourceId]));
  return sumWorkHours([
    ...dailyLogs.filter(log => log.date === date && (log.resourceId ?? owners.get(log.taskId)) === resourceId),
    ...nonTaskLogs.filter(log => log.date === date && log.resourceId === resourceId),
  ]);
};

export interface MonthlyWorkSummary {
  limit: number;
  worked: number;
  remainingHours: number;
  remainingWorkingDays: number;
  perDayAllowance: number | null;
  exceeded: boolean;
  atRisk: boolean;
}

export const monthlyWorkSummary = ({ resource, date, tasks, dailyLogs, nonTaskLogs }: {
  resource: Resource; date: string; tasks: Task[]; dailyLogs: DailyLog[]; nonTaskLogs: NonTaskLog[];
}): MonthlyWorkSummary | null => {
  const limit = resource.monthlyHourLimit;
  if (limit === undefined) return null;
  const { start, end } = monthRange(date);
  const dates = new Set([...dailyLogs, ...nonTaskLogs].filter(log => log.date >= start && log.date <= date).map(log => log.date));
  const worked = roundWorkHours([...dates].reduce((sum, day) => sum + workedHoursOn(resource.id, day, tasks, dailyLogs, nonTaskLogs), 0));
  let remainingWorkingDays = 0;
  const next = parseLocalDate(date);
  next.setDate(next.getDate() + 1);
  while (toLocalDateStr(next) <= end) {
    if (isWorkingDay(next)) remainingWorkingDays++;
    next.setDate(next.getDate() + 1);
  }
  const remainingHours = Math.max(0, roundWorkHours(limit - worked));
  const perDayAllowance = remainingWorkingDays > 0 ? remainingHours / remainingWorkingDays : null;
  const exceeded = worked > limit;
  return { limit, worked, remainingHours, remainingWorkingDays, perDayAllowance, exceeded,
    atRisk: !exceeded && perDayAllowance !== null && perDayAllowance < resource.capacity };
};

export const formatTodayWorkHours = (summary: MonthlyWorkSummary): string => {
  const prefix = `今月の稼働は ${summary.worked.toFixed(1)} / ${summary.limit} 時間`;
  if (summary.exceeded) return `${prefix}。上限を${(summary.worked - summary.limit).toFixed(1)}時間超えています。`;
  return summary.perDayAllowance === null ? `${prefix}です。`
    : `${prefix}。残り${summary.remainingWorkingDays}営業日、1日あたり${summary.perDayAllowance.toFixed(1)}時間までです。`;
};

export const formatMeetingWorkHours = (name: string, summary: MonthlyWorkSummary): string => {
  const prefix = `${name}さん：今月 ${summary.worked.toFixed(1)} / ${summary.limit} 時間。`;
  if (summary.exceeded) return `${prefix}上限を${(summary.worked - summary.limit).toFixed(1)}時間超えています。`;
  return summary.atRisk && summary.perDayAllowance !== null
    ? `${prefix}このままだと上限を超えます（1日あたり${summary.perDayAllowance.toFixed(1)}時間まで）。` : prefix;
};

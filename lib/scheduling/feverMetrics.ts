import type { DailyLog, TaskStatusLog } from "../types.ts";
import { calculateSchedule } from "./cpm.ts";
import { calculateProjectBufferHours, getProjectBufferStatus } from "./buffers.ts";
import type { ScheduleInput } from "./types.ts";

/** 全画面で同じ計画・同じ分母を使用する。入力の日付は再計算済みであること。 */
export const getFeverMetrics = (input: ScheduleInput) => {
  const parents = new Set(input.tasks.map(t => t.parentId).filter(Boolean));
  const critical = input.tasks.filter(t => t.type === "regular" && t.isCritical && !parents.has(t.id));
  const duration = critical.reduce((sum, t) => sum + t.duration, 0);
  const completed = critical.reduce((sum, t) => sum + t.duration * (t.progress || 0) / 100, 0);
  const projectBuffer = calculateProjectBufferHours(input.tasks, input.bufferConfig, input.workingHoursPerDay, input.projectStartDate);
  return {
    ccProgress: duration > 0 ? completed / duration * 100 : 0,
    projectBuffer,
    ...getProjectBufferStatus(input.tasks, projectBuffer, input.workingHoursPerDay, input.projectStartDate),
  };
};

/** 既存の単日計算の入口。 */
export const getFeverMetricsAtDate = (
  input: ScheduleInput, dailyLogs: DailyLog[], statusLogs: TaskStatusLog[], date: string,
) => getFeverMetricsAtDateIndexed(input, dailyLogs, statusLogs, date);

/** 履歴も現在と同じ完了日差で算定する。基準計画自体の固定・世代管理は行わない。 */
export const getFeverMetricsAtDateIndexed = (
  input: ScheduleInput, dailyLogs: DailyLog[], statusLogs: TaskStatusLog[], date: string,
  index?: { daily: ReadonlyMap<string, DailyLog[]>; status: ReadonlyMap<string, TaskStatusLog[]> },
) => getFeverMetrics(getFeverScheduleAtDateIndexed(input, dailyLogs, statusLogs, date, index));

/** 今日の入力はそのまま使い、過去日だけ記録から状態を復元して再計算する。 */
export const getFeverScheduleAtDateIndexed = (
  input: ScheduleInput, dailyLogs: DailyLog[], statusLogs: TaskStatusLog[], date: string,
  index?: { daily: ReadonlyMap<string, DailyLog[]>; status: ReadonlyMap<string, TaskStatusLog[]> },
): ScheduleInput => {
  const now = new Date();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  if (date === today) return input;
  const tasks = input.tasks.map(task => {
    if (task.type !== "regular") return task;
    const logs = (index ? index.daily.get(task.id) ?? [] : dailyLogs).filter(l => l.taskId === task.id && l.date <= date);
    const actualDuration = logs.reduce((sum, l) => sum + l.hours, 0);
    const latest = (index ? index.status.get(task.id) ?? [] : statusLogs).filter(l => l.taskId === task.id && l.date <= date)
      .sort((a, b) => b.date.localeCompare(a.date))[0];
    const afterStatus = latest ? logs.filter(l => l.date > latest.date).reduce((sum, l) => sum + l.hours, 0) : 0;
    const remainingDuration = latest
      ? Math.max(0, latest.remainingDuration - afterStatus)
      : Math.max(0, task.duration - actualDuration);
    const total = actualDuration + remainingDuration;
    const progress = latest?.progress ?? (total > 0 ? actualDuration / total * 100 : 0);
    return { ...task, actualDuration, remainingDuration, progress };
  });
  return { ...input, tasks: calculateSchedule({ ...input, tasks }) };
};

import { roundWorkHours, sumWorkHours } from "./workHoursMath.ts";
import { getActualDates } from "./actualDates.ts";
import type { DailyLog, Task, TaskStatusLog } from "./types.ts";

/** ストアの履歴と担当者別EVMで同じ実績終了日の境界を使う。 */
export function getHistoricalTaskMetrics(
  t: Task, dateStr: string, tasks: readonly Task[],
  dailyLogs: readonly DailyLog[], taskStatusLogs: readonly TaskStatusLog[],
): { actual: number; progress: number; remaining: number } {
  const taskDailyLogs = dailyLogs.filter(
    (l) => l.taskId === t.id && l.date <= dateStr,
  );
  const actual = sumWorkHours(taskDailyLogs);

  const statuses = taskStatusLogs
    .filter((l) => l.taskId === t.id && l.date <= dateStr)
    .sort((a, b) => b.date.localeCompare(a.date));
  const latestStatus = statuses.length > 0 ? statuses[0] : null;
  const remaining = latestStatus
    ? latestStatus.remainingDuration
    : Math.max(0, roundWorkHours(t.duration - actual));

  let progress = 0;
  const expected = actual + remaining;
  const actualEnd = getActualDates(t, tasks, dailyLogs, taskStatusLogs).endDate;
  if (t.status === "done" && (!actualEnd || dateStr >= actualEnd)) {
    progress = 100;
  } else if (expected > 0) {
    progress = (actual / expected) * 100;
  }
  return { actual, progress, remaining };
}

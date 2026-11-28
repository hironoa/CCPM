import { getTaskPredecessorIds, type DailyLog, type Task, type TaskStatusLog } from "./types.ts";

// DailyScrumView と同じローカル日付の扱い。日付だけの文字列を UTC として解釈しない。
export const toLocalDateStr = (date: Date): string =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

export const parseLocalDate = (date: string): Date => {
  const [year, month, day] = date.split("-").map(Number);
  return new Date(year, month - 1, day);
};

export const ownLeafTasks = (tasks: Task[], resourceId: string): Task[] => {
  const parents = new Set(tasks.map(task => task.parentId));
  return tasks.filter(task => task.resourceId === resourceId && task.type === "regular" && !parents.has(task.id));
};

export const selectTodayTasks = (tasks: Task[], resourceId: string) => {
  const own = ownLeafTasks(tasks, resourceId);
  const start = (task: Task) => (task.earlyStart ?? task.startDate ?? task.manualStartDate)?.getTime() ?? Infinity;
  const byId = new Map(tasks.map(task => [task.id, task]));
  const waitingTaskIds = own.filter(task => getTaskPredecessorIds(task).some(id => byId.get(id)?.status !== "done"))
    .map(task => task.id);
  const waitingIds = new Set(waitingTaskIds);
  const rank = (task: Task) => task.status === "in_progress" ? 0 : waitingIds.has(task.id) ? 2 : 1;
  const active = own.filter(task => task.status !== "done" && task.status !== "on_hold")
    .sort((a, b) => rank(a) - rank(b) || start(a) - start(b));
  const blocked = own.filter(task => task.status === "on_hold");
  return { active, blocked, waitingTaskIds };
};

/** TimesheetView.getRemainingForDate と同じ、指定日までの実績・状態ログによる残り。 */
export const remainingForDate = (task: Task, date: string, dailyLogs: DailyLog[], statusLogs: TaskStatusLog[]): number => {
  const latest = statusLogs.filter(log => log.taskId === task.id && log.date <= date)
    .sort((a, b) => b.date.localeCompare(a.date))[0];
  const consumed = dailyLogs.filter(log => log.taskId === task.id && log.date <= date && (!latest || log.date > latest.date))
    .reduce((sum, log) => sum + log.hours, 0);
  return Math.max(0, (latest ? latest.remainingDuration : task.duration) - consumed);
};

export const progressMessage = (estimate: number, actual: number, remaining: number, hoursPerDay: number): string => {
  const format = (value: number) => String(Math.round(value * 10) / 10);
  const excess = actual + remaining - estimate;
  return excess > 0
    ? `見積もりより約${format(excess)}時間多くかかる見込みです。`
    : `予定どおりです。あと約${format(remaining / hoursPerDay)}日で終わる見込みです。`;
};

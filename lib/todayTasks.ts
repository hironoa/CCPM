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

/** updateTask が asOfDate に記録した完了ログ、またはその日の実績から選ぶ。 */
export const selectCompletedTodayTasks = (
  tasks: Task[], resourceId: string, date: string, dailyLogs: DailyLog[], statusLogs: TaskStatusLog[],
): Task[] => {
  const recordedIds = new Set([
    ...statusLogs.filter(log => log.date === date && log.progress === 100 && log.remainingDuration === 0).map(log => log.taskId),
    ...dailyLogs.filter(log => log.date === date).map(log => log.taskId),
  ]);
  return ownLeafTasks(tasks, resourceId).filter(task => task.status === "done" && recordedIds.has(task.id));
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

/** 画面内の固定を優先し、対象外になった場合だけ先頭へ戻す。 */
export const selectTodayWorkspaceTasks = (tasks: Task[], resourceId: string, pinnedId: string | null) => {
  const selection = selectTodayTasks(tasks, resourceId);
  const current = ownLeafTasks(tasks, resourceId).find(task => task.id === pinnedId) ?? selection.active[0];
  const next = selection.active.filter(task => task.id !== current?.id);
  return { ...selection, current, next, blocked: selection.blocked.filter(task => task.id !== current?.id) };
};

export const hasTodayInput = (taskId: string, resourceId: string, date: string, dailyLogs: DailyLog[]): boolean =>
  dailyLogs.some(log => log.taskId === taskId && log.resourceId === resourceId && log.date === date);

/** 次に入力する作業。その日の時間がまだ入っていない候補を先に選ぶ。 */
export const selectNextInputTask = (next: Task[], resourceId: string, date: string, dailyLogs: DailyLog[]): Task | undefined =>
  next.find(task => !hasTodayInput(task.id, resourceId, date, dailyLogs));

/** 進行中と選択日に完了した自分の末端作業について、時間の記入状況を返す。 */
export const todayInputStatus = (
  tasks: Task[], resourceId: string, date: string, dailyLogs: DailyLog[], statusLogs: TaskStatusLog[],
): string => {
  const completedIds = new Set(selectCompletedTodayTasks(tasks, resourceId, date, dailyLogs, statusLogs).map(task => task.id));
  const targets = ownLeafTasks(tasks, resourceId).filter(task => task.status === "in_progress" || completedIds.has(task.id));
  if (!targets.length) return "";
  const missing = targets.filter(task => !hasTodayInput(task.id, resourceId, date, dailyLogs));
  return missing.length
    ? `かけた時間がまだの作業が ${missing.length} 件あります：${missing.map(task => task.name).join("、")}`
    : "きょうの入力はそろっています。日報をコピーできます。";
};

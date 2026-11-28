import type { DailyLog, Task, TaskStatusLog } from "./types.ts";

export const QUANTITY_FIELDS = ["quantityTotal", "quantityUnit", "quantityDone"] as const;

/** 件数は時間入力の補助。日程計算には導いた残り時間だけを渡す。 */
export const deriveQuantityRemaining = (done: number, total: number, actual: number, duration: number): number | null => {
  if (!Number.isSafeInteger(total) || total <= 0 || !Number.isSafeInteger(done) || done < 0
    || !Number.isFinite(actual) || actual < 0 || !Number.isFinite(duration) || duration < 0) return null;
  if (done >= total) return 0;
  return Math.max(0.01, Math.round((done > 0 && actual > 0 ? (total - done) * actual / done : duration * (total - done) / total) * 100) / 100);
};

/** 未完了の作業の時間・進捗を見積もる。完了はストアの明示的な状態操作だけが決める。 */
export const deriveQuantityStatus = (done: number, total: number, actual: number, duration: number): Pick<TaskStatusLog, "progress" | "remainingDuration"> | null => {
  const estimate = deriveQuantityRemaining(done, total, actual, duration);
  if (estimate === null) return null;
  const remainingDuration = Math.max(0.01, estimate);
  const progress = done >= total ? 99
    : Math.min(99, Math.max(done > 0 ? 1 : 0, Math.round(actual / (actual + remainingDuration) * 100)));
  return { progress, remainingDuration };
};

/** 過去日の新規ログは直前の履歴を引き継ぐ。履歴がなければその日までの実績と件数で導く。 */
export const quantityStatusForDate = (task: Task, done: number, date: string, dailyLogs: DailyLog[], logs: TaskStatusLog[]): Pick<TaskStatusLog, "progress" | "remainingDuration"> | null => {
  const previous = logs.filter(log => log.taskId === task.id && log.date < date)
    .sort((a, b) => b.date.localeCompare(a.date))[0];
  if (previous) return { progress: previous.progress, remainingDuration: previous.remainingDuration };
  const actual = dailyLogs.filter(log => log.taskId === task.id && log.date <= date).reduce((sum, log) => sum + log.hours, 0);
  return deriveQuantityStatus(done, task.quantityTotal ?? 0, actual, task.duration);
};

/** 記録日の間隔を含む1日あたりの増分。入力は一作業分の履歴。今日には依存しない。 */
export const quantityPace = (logs: Pick<TaskStatusLog, "date" | "quantityDone">[]): number | null => {
  const days = new Map<string, number>();
  for (const log of logs) if (log.quantityDone !== undefined) days.set(log.date, log.quantityDone);
  const entries = [...days].sort(([a], [b]) => a.localeCompare(b)).slice(-6);
  if (entries.length < 2) return null;
  const rates = entries.slice(1).map(([date, done], index) => {
    const [previousDate, previousDone] = entries[index];
    const elapsed = (Date.parse(`${date}T00:00:00Z`) - Date.parse(`${previousDate}T00:00:00Z`)) / 86400000;
    return (done - previousDone) / elapsed;
  });
  return rates.reduce((sum, rate) => sum + rate, 0) / rates.length;
};

/** 空欄は項目の削除。不正な入力は null。分子はここから変更しない。 */
export const parseQuantityInput = (text: string): Partial<Task> | null => {
  const value = text.normalize("NFKC").trim();
  if (!value) return { quantityTotal: undefined, quantityUnit: undefined, quantityDone: undefined };
  const match = /^(\d+)\s*([^\d.+\-].*)?$/.exec(value);
  if (!match) return null;
  const total = Number(match[1]);
  if (!Number.isSafeInteger(total) || total <= 0) return null;
  const unit = match[2]?.trim();
  return { quantityTotal: total, quantityUnit: unit || undefined };
};

export const quantityInputText = (task: Pick<Task, "quantityTotal" | "quantityUnit">): string =>
  task.quantityTotal === undefined ? "" : `${task.quantityTotal}${task.quantityUnit ?? ""}`;

const latestQuantityLogs = (logs: TaskStatusLog[], date?: string): Map<string, TaskStatusLog> => {
  const latest = new Map<string, TaskStatusLog>();
  for (const log of logs) {
    if (log.quantityDone === undefined || date !== undefined && log.date > date) continue;
    if (!latest.has(log.taskId) || latest.get(log.taskId)!.date <= log.date) latest.set(log.taskId, log);
  }
  return latest;
};

/** 選択日までの記録がなければ、タスクのキャッシュにかかわらず0件。 */
export const quantityDoneForDate = (task: Task, date: string, logs: TaskStatusLog[]): number =>
  latestQuantityLogs(logs, date).get(task.id)?.quantityDone ?? 0;

/** 状態ログを唯一の正とする。記録がなければキャッシュ項目を持たない。 */
export const synchronizeQuantityDone = (tasks: Task[], logs: TaskStatusLog[]): Task[] => {
  const latest = latestQuantityLogs(logs);
  let changed = false;
  const result = tasks.map(task => {
    const done = task.quantityTotal === undefined ? undefined : latest.get(task.id)?.quantityDone;
    const invalidOverride = Object.hasOwn(task, "remainingOverridden") && (task.quantityTotal === undefined || task.remainingOverridden !== true);
    if (task.quantityDone === done && (done !== undefined || !Object.hasOwn(task, "quantityDone")) && !invalidOverride) return task;
    changed = true;
    const next = { ...task };
    if (invalidOverride) delete next.remainingOverridden;
    if (done === undefined) delete next.quantityDone;
    else next.quantityDone = done;
    return next;
  });
  return changed ? result : tasks;
};

export const laterQuantityConflict = (taskId: string, date: string, done: number, logs: TaskStatusLog[]): TaskStatusLog | undefined =>
  logs.filter(log => log.taskId === taskId && log.date > date && log.quantityDone !== undefined && log.quantityDone < done)
    .sort((a, b) => a.date.localeCompare(b.date))[0];

export const quantityProgressUpdates = (task: Task, done: number, date: string, logs: TaskStatusLog[]): (Partial<Task> & { asOfDate: string }) | null => {
  if (!Number.isSafeInteger(done) || done < 0 || task.quantityTotal === undefined) return null;
  // 後日に時間だけのログがあっても、入力日の時間は現在の総実績から導かない。
  if (task.status === "done" || logs.some(log => log.taskId === task.id && log.date > date)) return { quantityDone: done, asOfDate: date };
  const remaining = deriveQuantityRemaining(done, task.quantityTotal, task.actualDuration ?? 0, task.duration);
  return remaining === null ? null : { quantityDone: done, remainingDuration: remaining, asOfDate: date };
};

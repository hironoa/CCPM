import type { Task, TaskStatusLog } from "./types.ts";

export const QUANTITY_FIELDS = ["quantityTotal", "quantityUnit", "quantityDone"] as const;

/** 件数は時間入力の補助。日程計算には導いた残り時間だけを渡す。 */
export const deriveQuantityRemaining = (done: number, total: number, actual: number, duration: number): number | null => {
  if (!Number.isSafeInteger(total) || total <= 0 || !Number.isSafeInteger(done) || done < 0
    || !Number.isFinite(actual) || actual < 0 || !Number.isFinite(duration) || duration < 0) return null;
  if (done >= total) return 0;
  return Math.round((done > 0 && actual > 0 ? (total - done) * actual / done : duration * (total - done) / total) * 100) / 100;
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

export const quantityDoneForDate = (task: Task, date: string, logs: TaskStatusLog[]): number => {
  const history = logs.filter(log => log.taskId === task.id && log.date <= date && log.quantityDone !== undefined)
    .sort((a, b) => b.date.localeCompare(a.date));
  if (history.length) return history[0].quantityDone!;
  return logs.some(log => log.taskId === task.id && log.quantityDone !== undefined) ? 0 : task.quantityDone ?? 0;
};

export const quantityProgressUpdates = (task: Task, done: number, actual: number, date: string): (Partial<Task> & { asOfDate: string }) | null => {
  const remaining = deriveQuantityRemaining(done, task.quantityTotal ?? 0, actual, task.duration);
  return remaining === null ? null : { quantityDone: done, remainingDuration: remaining, asOfDate: date };
};

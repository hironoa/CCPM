import { getDayIndex } from "./ganttBarSpan.ts";
import { parseLocalDate } from "./todayTasks.ts";

type DatedRecord = { date: string };
type TaskRecord = DatedRecord & { taskId: string };

interface EvmHistoryScope {
  taskIds: ReadonlySet<string>;
  dailyLogs: readonly TaskRecord[];
  // 全員表示のときだけ渡す。空配列でも担当者別のログ判定とは区別する。
  feverHistory?: readonly DatedRecord[];
}

/** 基準日程と表示対象の実績のうち、最も早い日の1日前から表示する。 */
export function getEvmStartLoopDay(
  projectStartDate: Date,
  minStartDay: number,
  { taskIds, dailyLogs, feverHistory = [] }: EvmHistoryScope,
): number {
  let startDay = Math.min(-1, minStartDay - 1);
  for (const log of dailyLogs) {
    if (taskIds.has(log.taskId)) {
      startDay = Math.min(startDay, getDayIndex(parseLocalDate(log.date), projectStartDate) - 1);
    }
  }
  for (const record of feverHistory) {
    startDay = Math.min(startDay, getDayIndex(parseLocalDate(record.date), projectStartDate) - 1);
  }
  return startDay;
}

/** 開始前日の原点は、その日以前に表示対象の記録がない場合だけ0にする。 */
export function shouldZeroEvmActuals(
  day: number,
  date: string,
  { taskIds, dailyLogs, taskStatusLogs, feverHistory }: EvmHistoryScope & {
    taskStatusLogs: readonly TaskRecord[];
  },
): boolean {
  if (day !== -1) return false;
  if (feverHistory !== undefined) {
    return !feverHistory.some(record => record.date <= date);
  }
  const hasRecord = (record: TaskRecord) => taskIds.has(record.taskId) && record.date <= date;
  return !dailyLogs.some(hasRecord) && !taskStatusLogs.some(hasRecord);
}

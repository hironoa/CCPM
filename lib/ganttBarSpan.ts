import { getDisplayEndDate } from "./endDateDisplay.ts";

const DAY_MS = 24 * 60 * 60 * 1000;

const localMidnight = (date: Date) =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();

/** 基準日から数えた暦日の番号。夏時間で1日が24時間でない日があっても暦どおりに数える。 */
export const getDayIndex = (date: Date, origin: Date): number =>
  Math.round((localMidnight(date) - localMidnight(origin)) / DAY_MS);

/**
 * ガントのバーが占める日の範囲 [start, end)。
 *
 * 計画は時間単位で持つが、ガントの目盛りと開始日・終了日の欄は日単位なので、
 * バーも開始日の左端から終了日の右端までを塗る。半日の作業でも1日ぶんになる。
 * 開始と終了が同じ（長さを決められない）ときは fallbackDays を切り上げて使う。
 */
export const getBarDaySpan = (
  start: Date | undefined,
  finish: Date | undefined,
  origin: Date,
  fallbackDays = 0,
): { start: number; end: number } => {
  if (!start || isNaN(start.getTime())) {
    return { start: 0, end: Math.max(0, Math.ceil(fallbackDays)) };
  }
  const startIndex = getDayIndex(start, origin);
  if (!finish || isNaN(finish.getTime()) || finish.getTime() <= start.getTime()) {
    return { start: startIndex, end: startIndex + Math.max(0, Math.ceil(fallbackDays)) };
  }
  // 終了が深夜0時ちょうどなら前日の終わり。終了日の欄と同じ読み方にそろえる。
  const endIndex = getDayIndex(getDisplayEndDate(finish), origin) + 1;
  return { start: startIndex, end: Math.max(endIndex, startIndex + 1) };
};

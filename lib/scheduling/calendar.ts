/**
 * 稼働日と稼働時間の計算。
 *
 * 土日と日本の祝日を非稼働日として扱う。`japanese-holidays` への依存を持つのはここだけ。
 * すべて純関数で、store.ts を import してはならない。
 *
 * 既存の import を壊さないよう、`lib/store.ts` はこれらを再 export している。
 */
import JapaneseHolidays from "japanese-holidays";

/**
 * 稼働時間の既定値の供給元。
 *
 * これらの計算は本来 `customWorkingHoursPerDay` を受け取るが、省略された場合は
 * プロジェクト設定の値へ落ちる。移設前はストアの状態を直接読んでいたため依存があり、
 * そのまま持ち込むと store.ts との循環参照になる。
 *
 * 振る舞いを変えずに依存を断つため、供給元を差し替え可能にした。実際の配線は
 * store.ts の読み込み時に行われる。
 */
let workingHoursPerDayProvider: () => number | undefined = () => undefined;

export const setWorkingHoursPerDayProvider = (
  provider: () => number | undefined,
): void => {
  workingHoursPerDayProvider = provider;
};

export const isWorkingDay = (d: Date): boolean => {
  if (isNaN(d.getTime())) return true; // Prevent infinite loop if invalid
  const day = d.getDay();
  if (day === 0 || day === 6) return false;
  if (JapaneseHolidays.isHoliday(d)) return false;
  return true;
};

export const snapToWorkingDay = (timeMs: number): number => {
  if (isNaN(timeMs)) return timeMs;
  let d = new Date(timeMs);
  while (!isWorkingDay(d)) {
    d.setDate(d.getDate() + 1);
  }
  return d.getTime();
};

export const snapToWorkingDayBackward = (timeMs: number): number => {
  if (isNaN(timeMs)) return timeMs;
  let d = new Date(timeMs);
  while (!isWorkingDay(d)) {
    d.setDate(d.getDate() - 1);
  }
  return d.getTime();
};

export const addWorkingHoursMs = (
  startMs: number,
  hours: number,
  customWorkingHoursPerDay?: number,
): number => {
  if (isNaN(startMs) || isNaN(hours)) return startMs;
  if (hours <= 0) return snapToWorkingDay(startMs);
  let current = new Date(startMs);
  const workingHoursPerDay =
    customWorkingHoursPerDay || workingHoursPerDayProvider() || 6;
  let targetAddedMs = (hours / workingHoursPerDay) * 24 * 60 * 60 * 1000;

  while (targetAddedMs > 0) {
    let startOfDay = new Date(
      current.getFullYear(),
      current.getMonth(),
      current.getDate(),
    );
    let endOfDay = new Date(startOfDay.getFullYear(), startOfDay.getMonth(), startOfDay.getDate() + 1);
    let available = endOfDay.getTime() - current.getTime();

    if (isWorkingDay(startOfDay)) {
      if (targetAddedMs <= available) {
        current.setTime(current.getTime() + targetAddedMs);
        targetAddedMs = 0;
      } else {
        targetAddedMs -= available;
        current.setTime(endOfDay.getTime());
      }
    } else {
      current.setTime(endOfDay.getTime());
    }
  }
  return current.getTime();
};

export const subWorkingHoursMs = (
  endMs: number,
  hours: number,
  customWorkingHoursPerDay?: number,
): number => {
  if (isNaN(endMs) || isNaN(hours)) return endMs;
  if (hours <= 0) return snapToWorkingDayBackward(endMs);
  let current = new Date(endMs);
  const workingHoursPerDay =
    customWorkingHoursPerDay || workingHoursPerDayProvider() || 6;
  let targetSubMs = (hours / workingHoursPerDay) * 24 * 60 * 60 * 1000;

  while (targetSubMs > 0) {
    let startOfDay = new Date(
      current.getFullYear(),
      current.getMonth(),
      current.getDate(),
    );
    let available = current.getTime() - startOfDay.getTime();

    if (available === 0) {
      current.setDate(current.getDate() - 1);
      startOfDay = new Date(
        current.getFullYear(),
        current.getMonth(),
        current.getDate(),
      );
      current = new Date(startOfDay.getFullYear(), startOfDay.getMonth(), startOfDay.getDate() + 1);
      available = 24 * 60 * 60 * 1000;
    }

    if (isWorkingDay(startOfDay)) {
      if (targetSubMs <= available) {
        current.setTime(current.getTime() - targetSubMs);
        targetSubMs = 0;
      } else {
        targetSubMs -= available;
        current.setTime(startOfDay.getTime());
      }
    } else {
      current.setTime(startOfDay.getTime());
    }
  }
  return current.getTime();
};

export const getWorkingHoursDiff = (
  startMs: number, endMs: number, customWorkingHoursPerDay?: number,
): number => {
  if (isNaN(startMs) || isNaN(endMs)) return 0;
  if (startMs > endMs) return -getWorkingHoursDiff(endMs, startMs, customWorkingHoursPerDay);

  let current = new Date(startMs);
  let totalWorkingMs = 0;
  const workingHoursPerDay = customWorkingHoursPerDay || workingHoursPerDayProvider() || 6;

  while (current.getTime() < endMs) {
    let startOfDay = new Date(
      current.getFullYear(),
      current.getMonth(),
      current.getDate(),
    );
    let endOfDay = new Date(startOfDay.getFullYear(), startOfDay.getMonth(), startOfDay.getDate() + 1);

    let chunkEnd = Math.min(endMs, endOfDay.getTime());
    let chunkDuration = chunkEnd - current.getTime();

    if (isWorkingDay(startOfDay)) {
      totalWorkingMs += chunkDuration;
    }

    current.setTime(chunkEnd);
  }

  return (totalWorkingMs / (24 * 60 * 60 * 1000)) * workingHoursPerDay;
};

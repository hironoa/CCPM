import type { Task } from "./types.ts";

type DatedTask = Pick<Task, "earlyStart" | "earlyFinish" | "manualStartDate" | "manualEndDate" | "startDate" | "endDate">;

/**
 * 欄に出す開始日。ガントのバーと同じ計算結果を優先する。
 * 入力した開始日は「これより前には始めない」条件で、先行タスクや休日で後ろへずれることがある。
 */
export const getScheduledStart = (task: DatedTask): Date | undefined =>
  task.earlyStart || task.manualStartDate || task.startDate;

/** 欄に出す終了日。ガントのバーと同じ計算結果を優先する。 */
export const getScheduledEnd = (task: DatedTask): Date | undefined =>
  task.earlyFinish || task.manualEndDate || task.endDate;

/** 入力した終了日までに見積もりが収まらず、計算上の終了がそれより後になっている。 */
export const isManualEndExceeded = (task: DatedTask): boolean =>
  !!task.manualEndDate && !!task.earlyFinish &&
  new Date(task.earlyFinish).getTime() > new Date(task.manualEndDate).getTime();

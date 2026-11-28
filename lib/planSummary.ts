import { getDisplayEndDate } from "./endDateDisplay.ts";
import type { Task } from "./types.ts";
import { getEstimateStatus } from "./estimateStatus.ts";

export interface PlanSummary {
  endDate: Date | null;
  bufferEndDate: Date | null;
  taskCount: number;
  totalHours: number;
  unestimatedCount: number;
  unassignedCount: number;
  overlappingCount: number;
}

const validDate = (date: Date | undefined): date is Date =>
  date !== undefined && Number.isFinite(date.getTime());

/** 計算済みの日程を読むだけで、入力・基準日・保存状態は変更しない。 */
export const getPlanSummary = (tasks: readonly Task[]): PlanSummary => {
  const parentIds = new Set(tasks.map((task) => task.parentId));
  const result: PlanSummary = {
    endDate: null,
    bufferEndDate: null,
    taskCount: 0,
    totalHours: 0,
    unestimatedCount: getEstimateStatus(tasks).unestimatedCount,
    unassignedCount: 0,
    overlappingCount: 0,
  };
  const intervals = new Map<string, { id: string; start: number; end: number }[]>();
  for (const task of tasks) {
    if (validDate(task.endDate)) {
      if (task.type === "regular" && (!result.endDate || task.endDate > result.endDate)) {
        result.endDate = task.endDate;
      }
      if (task.type === "project_buffer" && (!result.bufferEndDate || task.endDate > result.bufferEndDate)) {
        result.bufferEndDate = task.endDate;
      }
    }
    if (task.type !== "regular" || parentIds.has(task.id)) continue;
    result.taskCount++;
    result.totalHours += task.duration;
    if (task.status === "done") continue;
    if (!task.resourceId) {
      result.unassignedCount++;
      continue;
    }
    if (!validDate(task.startDate) || !validDate(task.endDate) || task.startDate >= task.endDate) continue;
    const group = intervals.get(task.resourceId) ?? [];
    group.push({ id: task.id, start: task.startDate.getTime(), end: task.endDate.getTime() });
    intervals.set(task.resourceId, group);
  }

  const overlappingIds = new Set<string>();
  for (const group of intervals.values()) {
    group.sort((a, b) => a.start - b.start);
    let latest: (typeof group)[number] | undefined;
    for (const interval of group) {
      // 直前までで最も遅い終端だけを比較する。包含・連鎖も O(n) で数える。
      if (latest && interval.start < latest.end) {
        overlappingIds.add(latest.id);
        overlappingIds.add(interval.id);
      }
      if (!latest || interval.end > latest.end) latest = interval;
    }
  }
  result.overlappingCount = overlappingIds.size;
  return result;
};

export const formatPlanDate = (date: Date): string => {
  const displayDate = getDisplayEndDate(date);
  return `${displayDate.getMonth() + 1}月${displayDate.getDate()}日（${"日月火水木金土"[displayDate.getDay()]}）`;
};

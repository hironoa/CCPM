import { quantityDoneForDate } from "./quantityProgress.ts";
import type { DailyLog, DailyScrumRecord, Task, TaskStatusLog } from "./types.ts";
import { ownLeafTasks, parseLocalDate, remainingForDate, selectTodayTasks, toLocalDateStr } from "./todayTasks.ts";

export interface DailyReportInput {
  date: string;
  resourceId: string;
  resourceName: string;
  tasks: Task[];
  dailyLogs: DailyLog[];
  taskStatusLogs: TaskStatusLog[];
  dailyScrumRecords: Record<string, DailyScrumRecord>;
}

export const commentsForDate = (tasks: Task[], date: string) => tasks.flatMap(task =>
  (task.comments ?? []).filter(comment => toLocalDateStr(new Date(comment.createdAt)) === date)
    .map(comment => ({ ...comment, taskId: task.id, taskName: task.name })),
);

export const buildDailyReport = (input: DailyReportInput): string => {
  const { date, resourceId, resourceName, tasks, dailyLogs, taskStatusLogs, dailyScrumRecords } = input;
  const day = parseLocalDate(date);
  const own = ownLeafTasks(tasks, resourceId);
  const { active, blocked } = selectTodayTasks(tasks, resourceId);
  const logs = dailyLogs.filter(log => log.date === date && log.resourceId === resourceId);
  const hours = (id: string) => logs.filter(log => log.taskId === id).reduce((sum, log) => sum + log.hours, 0);
  const remaining = (task: Task) => remainingForDate(task, date, dailyLogs, taskStatusLogs);
  // 件数のある作業は、後日の完了状態や誤った過去ログだけで完了と判定しない。
  const hasCompletedQuantity = (task: Task) => task.quantityTotal === undefined
    || quantityDoneForDate(task, date, taskStatusLogs) >= task.quantityTotal;
  const completedIds = new Set(taskStatusLogs.filter(log => {
    const task = tasks.find(task => task.id === log.taskId);
    return log.date === date && log.progress === 100 && log.remainingDuration === 0
      && (!task || hasCompletedQuantity(task));
  }).map(log => log.taskId));
  // 状態ログ自体には保留の状態がないため、既存のその日のスクラム記録を使う。
  const blockedIds = dailyScrumRecords[date]?.resourcePlans[resourceId]?.blockedTaskIds ?? [];
  const labels = { todo: "未着手", in_progress: "進行中", on_hold: "保留", done: "完了" };
  const updatedIds = new Set(taskStatusLogs.filter(log => log.date === date).map(log => log.taskId));
  const ownIds = new Set(own.map(task => task.id));
  const parents = new Set(tasks.map(task => task.parentId));
  const worked = tasks.filter(task => task.type === "regular" && !parents.has(task.id) && (
    logs.some(log => log.taskId === task.id) || ownIds.has(task.id) && (
      (task.quantityTotal !== undefined && updatedIds.has(task.id)) || completedIds.has(task.id) || blockedIds.includes(task.id) && updatedIds.has(task.id)
    )
  ));
  const workLines = worked.map(task => {
    const detail = hasCompletedQuantity(task) && (completedIds.has(task.id) || task.status === "done" && remaining(task) === 0)
      ? "完了"
      : `残り ${remaining(task)} 時間（${blockedIds.includes(task.id) ? "保留" : labels[task.status]}）`;
    if (task.quantityTotal !== undefined) {
      const done = quantityDoneForDate(task, date, taskStatusLogs);
      const previous = taskStatusLogs.filter(log => log.taskId === task.id && log.date < date && log.quantityDone !== undefined)
        .sort((a, b) => b.date.localeCompare(a.date))[0]?.quantityDone ?? 0;
      const amount = `${done} / ${task.quantityTotal} ${task.quantityUnit || "件"}`;
      return `・${task.name}：${amount}${detail === "完了" ? "、完了" : `（きょう ${done - previous} ${task.quantityUnit || "件"}）、${hours(task.id).toFixed(1)} 時間`}`;
    }
    return `・${task.name}：${hours(task.id).toFixed(1)} 時間、${detail}`;
  });
  const nextLines = active.slice(0, 3).map(task => `・${task.name}${task.quantityTotal !== undefined ? `（残り ${Math.max(0, task.quantityTotal - quantityDoneForDate(task, date, taskStatusLogs))} ${task.quantityUnit || "件"}）` : task.status === "in_progress" ? `（残り ${task.remainingDuration ?? remaining(task)} 時間）` : ""}`);
  const notes = [
    ...commentsForDate(own, date).map(comment => `・${comment.taskName}：${comment.text}`),
    ...blocked.map(task => `・${task.name}（保留）：${task.onHoldReason?.trim() || "理由は未入力"}`),
  ];
  const section = (lines: string[]) => lines.length ? lines.join("\n") : "・なし";
  return [
    `【日報】${day.getMonth() + 1}/${day.getDate()}（${["日", "月", "火", "水", "木", "金", "土"][day.getDay()]}）${resourceName}`,
    "■ きょうの作業", section(workLines), "■ あしたの予定", section(nextLines),
    "■ 困りごと・コメント", section(notes), "■ 勤怠",
    `・作業時間 ${logs.reduce((sum, log) => sum + log.hours, 0).toFixed(1)} 時間`,
  ].join("\n");
};

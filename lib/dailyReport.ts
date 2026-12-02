import { sumWorkHours } from "./workHoursMath.ts";
import { monthlyWorkSummary, workedHoursOn } from "./workHours.ts";
import { remainingIncreaseOn } from "./meetingAgenda.ts";
import { getTaskPathName } from "./taskPath.ts";
import { quantityDoneForDate } from "./quantityProgress.ts";
import type { DailyLog, DailyScrumRecord, NonTaskLog, Resource, Task, TaskStatusLog } from "./types.ts";
import { ownLeafTasks, parseLocalDate, remainingForDate, selectTodayTasks, selectTomorrowPlan, taskGoal, toLocalDateStr } from "./todayTasks.ts";

export interface DailyReportInput {
  nonTaskLogs?: NonTaskLog[];
  resources?: Resource[];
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
  // 同じ名前の作業を見分けられるよう、親タスクの名前を前に付ける。
  const name = (task: Task) => getTaskPathName(task, tasks);
  const own = ownLeafTasks(tasks, resourceId);
  const { blocked } = selectTodayTasks(tasks, resourceId);
  const logs = dailyLogs.filter(log => log.date === date && log.resourceId === resourceId);
  const hours = (id: string) => sumWorkHours(logs.filter(log => log.taskId === id));
  const remaining = (task: Task) => remainingForDate(task, date, dailyLogs, taskStatusLogs);
  const completedIds = new Set(taskStatusLogs.filter(log => log.date === date && log.progress === 100 && log.remainingDuration === 0).map(log => log.taskId));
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
  const planTaskIds = dailyScrumRecords[date]?.resourcePlans[resourceId]?.planTaskIds;
  const plannedIds = new Set(planTaskIds);
  const planned = own.filter(task => plannedIds.has(task.id));
  const touchedIds = new Set([...logs.map(log => log.taskId), ...updatedIds]);
  const finishedOnDate = (task: Task) => completedIds.has(task.id)
    || touchedIds.has(task.id) && task.status === "done" && remaining(task) === 0;
  const finished = planned.filter(finishedOnDate);
  const continued = planned.filter(task => !finishedOnDate(task) && touchedIds.has(task.id));
  const carried = planned.filter(task => !finishedOnDate(task) && !touchedIds.has(task.id));
  const planLines = planned.length ? [
    `・${planned.length} 件：終わった ${finished.length}、続き ${continued.length}、持ち越し ${carried.length}`,
    ...(carried.length ? [`・持ち越し：${carried.map(name).join("、")}`] : []),
    ...planned.flatMap(task => {
      const goal = taskGoal(dailyScrumRecords, date, resourceId, task.id);
      return goal ? [`・${name(task)}の目標：${goal}`] : [];
    }),
  ] : ["・予定なし"];
  const workLines = worked.map(task => {
    const unplanned = planTaskIds !== undefined && !plannedIds.has(task.id) ? "（予定になかった作業）" : "";
    const detail = finishedOnDate(task)
      ? "完了"
      : `残り ${remaining(task)} 時間（${blockedIds.includes(task.id) ? "保留" : labels[task.status]}）`;
    if (task.quantityTotal !== undefined) {
      const done = quantityDoneForDate(task, date, taskStatusLogs);
      const previous = taskStatusLogs.filter(log => log.taskId === task.id && log.date < date && log.quantityDone !== undefined)
        .sort((a, b) => b.date.localeCompare(a.date))[0]?.quantityDone ?? 0;
      const amount = `${done} / ${task.quantityTotal} ${task.quantityUnit || "件"}`;
      return `・${name(task)}：${amount}${detail === "完了" ? "、完了" : `（きょう ${done - previous} ${task.quantityUnit || "件"}）、${hours(task.id).toFixed(1)} 時間`}${unplanned}`;
    }
    return `・${name(task)}：${hours(task.id).toFixed(1)} 時間、${detail}${unplanned}`;
  });
  const tomorrow = selectTomorrowPlan(tasks, resourceId, date, dailyScrumRecords, dailyLogs, taskStatusLogs);
  const nextLines = tomorrow.tasks.map(task => `・${name(task)}${task.quantityTotal !== undefined ? `（残り ${Math.max(0, task.quantityTotal - quantityDoneForDate(task, date, taskStatusLogs))} ${task.quantityUnit || "件"}）` : task.status === "in_progress" ? `（残り ${task.remainingDuration ?? remaining(task)} 時間）` : ""}${taskGoal(dailyScrumRecords, tomorrow.date, resourceId, task.id) ? `：${taskGoal(dailyScrumRecords, tomorrow.date, resourceId, task.id)}` : ""}`);
  const notes = [
    ...commentsForDate(own, date).map(comment => {
      const task = tasks.find(task => task.id === comment.taskId);
      return `・${task ? name(task) : comment.taskName}：${comment.text}`;
    }),
    ...blocked.map(task => `・${name(task)}（保留）：${task.onHoldReason?.trim() || "理由は未入力"}`),
  ];
  // 残りが増えた理由は、遅れへの対策を考える材料として日報にも残す。
  // 理由を選んだあとで残りを前の日以下に直した分は、増えていないので載せない。
  for (const task of own) {
    const reason = remainingIncreaseOn(task, date, dailyLogs, taskStatusLogs)?.reason;
    if (reason) notes.push(`・${name(task)}（残りが増えた）：${reason}`);
  }
  const nonTaskLogs = input.nonTaskLogs ?? [];
  const nonTaskHours = sumWorkHours(nonTaskLogs.filter(log => log.resourceId === resourceId && log.date === date));
  const totalHours = workedHoursOn(resourceId, date, tasks, dailyLogs, nonTaskLogs);
  const resource = input.resources?.find(item => item.id === resourceId);
  const summary = resource ? monthlyWorkSummary({ resource, date, tasks, dailyLogs, nonTaskLogs }) : null;
  const attendance = nonTaskHours > 0
    ? `・稼働 ${totalHours.toFixed(1)} 時間（作業 ${(totalHours - nonTaskHours).toFixed(1)}、作業以外 ${nonTaskHours.toFixed(1)}）`
    : `・作業時間 ${totalHours.toFixed(1)} 時間`;
  const section = (lines: string[]) => lines.length ? lines.join("\n") : "・なし";
  return [
    `【日報】${day.getMonth() + 1}/${day.getDate()}（${["日", "月", "火", "水", "木", "金", "土"][day.getDay()]}）${resourceName}`,
    ...(planTaskIds !== undefined ? ["■ きょうの予定", ...planLines] : []),
    "■ きょうの作業", section(workLines), "■ あしたの予定", section(nextLines),
    "■ 困りごと・コメント", section(notes), "■ 勤怠",
    attendance + (summary ? `（今月 ${summary.worked.toFixed(1)} / ${summary.limit} 時間）` : ""),
  ].join("\n");
};

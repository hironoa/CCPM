import type { State } from "./store.ts";
import type { TaskStatus } from "./types.ts";

type TodayStore = Pick<State, "tasks" | "getOrCreateDailyScrumRecord" | "updateDailyScrumPlan" | "updateTask" | "setTaskOnHoldReason">;

/** 既存の状態変更とスクラムの列移動を、同じ同期イベント内（Undo 1手）で実行する。 */
export const changeTodayTaskStatus = (
  store: TodayStore, taskId: string, date: string,
  status: Exclude<TaskStatus, "todo">, reason?: string,
): void => {
  const task = store.tasks.find(task => task.id === taskId);
  if (!task?.resourceId) return;
  if (task.status === status) {
    if (status === "on_hold" && reason !== undefined && reason !== task.onHoldReason) store.setTaskOnHoldReason(taskId, reason);
    return;
  }
  const record = store.getOrCreateDailyScrumRecord(date);
  const plan = record.resourcePlans[task.resourceId] ?? { plannedTaskIds: [], blockedTaskIds: [] };
  // KanbanView と同じく status だけで連動させる。remainingDuration を添えると
  // 実績0の完了が進捗0へ再計算されてしまう。日付はタイムシートと同じ asOfDate。
  store.updateTask(taskId, { status, asOfDate: date });
  if (status === "on_hold" && reason !== undefined && reason !== task.onHoldReason) {
    store.setTaskOnHoldReason(taskId, reason);
  }
  const planned = plan.plannedTaskIds.filter(id => id !== taskId);
  const blocked = plan.blockedTaskIds.filter(id => id !== taskId);
  if (status === "in_progress") planned.push(taskId);
  if (status === "on_hold") blocked.push(taskId);
  store.updateDailyScrumPlan(date, task.resourceId, planned, blocked);
};

/** 完了ログのない旧データでも、実績の追記だけで完了を取り消さない。 */
export const updateTodayDailyLog = (
  getState: () => Pick<State, "tasks" | "taskStatusLogs" | "updateDailyLog" | "updateTask">,
  taskId: string, date: string, hours: number, startTime: number | undefined, resourceId: string,
): void => {
  const before = getState();
  const wasDone = before.tasks.find(task => task.id === taskId)?.status === "done";
  before.updateDailyLog(taskId, date, hours, startTime, resourceId);
  if (!wasDone) return;
  const after = getState();
  const task = after.tasks.find(task => task.id === taskId);
  if (!task || task.status === "done" && task.progress === 100 && task.remainingDuration === 0) return;
  const completionLog = before.taskStatusLogs
    .filter(log => log.taskId === taskId && log.progress === 100 && log.remainingDuration === 0)
    .sort((a, b) => b.date.localeCompare(a.date))[0];
  // 通常の完了ログがあれば再適用は不要。欠落している場合だけ既存の完了操作で補う。
  after.updateTask(taskId, { status: "done", asOfDate: completionLog?.date ?? date });
};

/** あしたの予定を、次の営業日のスクラム記録に書く。保留の一覧は既存の内容を保つ。 */
export const setTomorrowPlan = (
  store: Pick<State, "getOrCreateDailyScrumRecord" | "updateDailyScrumPlan" | "setDailyPlanTaskIds">,
  resourceId: string, planDate: string, taskIds: string[],
): void => {
  const record = store.getOrCreateDailyScrumRecord(planDate);
  const blocked = record.resourcePlans[resourceId]?.blockedTaskIds ?? [];
  store.setDailyPlanTaskIds(planDate, resourceId, taskIds);
  store.updateDailyScrumPlan(planDate, resourceId, taskIds, blocked);
};

type PlanStore = Pick<State, "tasks" |
  "getOrCreateDailyScrumRecord" | "updateDailyScrumPlan" | "setDailyPlanTaskIds">;

/** 予定の確定と朝会の列更新を同じ同期イベント内（Undo 1手）で実行する。 */
export const setTodayPlan = (
  store: PlanStore, resourceId: string, date: string, taskIds: string[], previousTaskIds: string[],
): void => {
  const record = store.getOrCreateDailyScrumRecord(date);
  const plan = record.resourcePlans[resourceId];
  const blocked = plan?.blockedTaskIds ?? [];
  const selectedIds = new Set(taskIds);
  const removedIds = new Set(previousTaskIds.filter(id => !selectedIds.has(id)));
  const plannedIds = new Set((plan?.plannedTaskIds ?? []).filter(id => !removedIds.has(id)));
  const activeIds = new Set(store.tasks.filter(task => task.status !== "done" && task.status !== "on_hold").map(task => task.id));
  for (const id of taskIds) {
    if (activeIds.has(id)) plannedIds.add(id);
  }
  store.setDailyPlanTaskIds(date, resourceId, taskIds);
  store.updateDailyScrumPlan(date, resourceId, [...plannedIds], blocked);
};

export const ensureTodayPlanFixed = (
  store: Pick<State, "dailyScrumRecords" | "setDailyPlanTaskIds">,
  resourceId: string, date: string, displayedTaskIds: string[],
): void => {
  if (store.dailyScrumRecords[date]?.resourcePlans[resourceId]?.planTaskIds !== undefined) return;
  store.setDailyPlanTaskIds(date, resourceId, displayedTaskIds);
};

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

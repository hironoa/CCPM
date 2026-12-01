import { roundWorkHours, sumWorkHours } from "./workHoursMath.ts";
import { isWorkingDay } from "./scheduling/calendar.ts";
import { getShortTaskPathName } from "./taskPath.ts";
import { getTaskPredecessorIds, type DailyLog, type DailyScrumRecord, type Task, type TaskStatusLog } from "./types.ts";

/** デイリースクラムのカードと同じ担当者・作業の目標を読む。 */
export const taskGoal = (
  dailyScrumRecords: Record<string, DailyScrumRecord>, date: string, resourceId: string, taskId: string,
): string => dailyScrumRecords[date]?.goals?.[`${resourceId}-${taskId}`]?.trim() ?? "";

export type TodayScene = "plan" | "results" | "closing";

export const initialTodayScene = (input: {
  date: string; today: string; planFixed: boolean; hasCandidates: boolean;
}): TodayScene => {
  if (input.date < input.today) return "results";
  return input.date === input.today && !input.planFixed && input.hasCandidates ? "plan" : "results";
};

// DailyScrumView と同じローカル日付の扱い。日付だけの文字列を UTC として解釈しない。
export const toLocalDateStr = (date: Date): string =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

export const parseLocalDate = (date: string): Date => {
  const [year, month, day] = date.split("-").map(Number);
  return new Date(year, month - 1, day);
};

/** date の次の営業日（土日・祝日を飛ばす）。日付文字列はローカル日付として扱う。 */
export const nextWorkingDate = (date: string): string => {
  const current = parseLocalDate(date);
  current.setDate(current.getDate() + 1);
  for (let guard = 0; guard < 31 && !isWorkingDay(current); guard++) current.setDate(current.getDate() + 1);
  return toLocalDateStr(current);
};

/** date の前の営業日（土日・祝日を飛ばす）。 */
export const previousWorkingDate = (date: string): string => {
  const current = parseLocalDate(date);
  current.setDate(current.getDate() - 1);
  for (let guard = 0; guard < 31 && !isWorkingDay(current); guard++) current.setDate(current.getDate() - 1);
  return toLocalDateStr(current);
};

export const ownLeafTasks = (tasks: Task[], resourceId: string): Task[] => {
  const parents = new Set(tasks.map(task => task.parentId));
  return tasks.filter(task => task.resourceId === resourceId && task.type === "regular" && !parents.has(task.id));
};

export const selectTodayTasks = (tasks: Task[], resourceId: string) => {
  const own = ownLeafTasks(tasks, resourceId);
  const start = (task: Task) => (task.earlyStart ?? task.startDate ?? task.manualStartDate)?.getTime() ?? Infinity;
  const byId = new Map(tasks.map(task => [task.id, task]));
  const waitingTaskIds = own.filter(task => getTaskPredecessorIds(task).some(id => byId.get(id)?.status !== "done"))
    .map(task => task.id);
  const waitingIds = new Set(waitingTaskIds);
  const rank = (task: Task) => task.status === "in_progress" ? 0 : waitingIds.has(task.id) ? 2 : 1;
  const active = own.filter(task => task.status !== "done" && task.status !== "on_hold")
    .sort((a, b) => rank(a) - rank(b) || start(a) - start(b));
  const blocked = own.filter(task => task.status === "on_hold");
  return { active, blocked, waitingTaskIds };
};

/** 予定に入れた日に手をつけず、いまも進められる自分の作業を保存順で返す。 */
export const carryOverTasks = (
  tasks: Task[], resourceId: string, planDate: string,
  dailyScrumRecords: Record<string, DailyScrumRecord>, dailyLogs: DailyLog[], statusLogs: TaskStatusLog[],
): Task[] => {
  const plannedIds = dailyScrumRecords[planDate]?.resourcePlans[resourceId]?.planTaskIds ?? [];
  const own = new Map(ownLeafTasks(tasks, resourceId).map(task => [task.id, task]));
  const touchedIds = new Set([
    ...dailyLogs.filter(log => log.date === planDate && log.resourceId === resourceId).map(log => log.taskId),
    ...statusLogs.filter(log => log.date === planDate).map(log => log.taskId),
  ]);
  return [...new Set(plannedIds)].flatMap(id => {
    const task = own.get(id);
    return task && task.status !== "done" && task.status !== "on_hold" && !touchedIds.has(id) ? [task] : [];
  });
};

/** 自動の3件を残し、持ち越しを候補の順で加える。候補にない持ち越しは末尾に置く。 */
export const defaultPlanTasks = (active: Task[], carry: Task[]): Task[] => {
  const selectedIds = new Set([...active.slice(0, 3), ...carry].map(task => task.id));
  const planned = active.filter(task => selectedIds.has(task.id));
  const activeIds = new Set(active.map(task => task.id));
  return [...planned, ...carry.filter(task => !activeIds.has(task.id))];
};

const tomorrowPlanTasks = (candidates: Task[], selectedIds: ReadonlySet<string>, carry: Task[]): Task[] => {
  const selected = candidates.filter(task => selectedIds.has(task.id));
  return selected.length ? selected : defaultPlanTasks(candidates, carry);
};

/** 保存するあしたの予定。選択が空なら自動の3件と持ち越しに戻す。 */
export const tomorrowPlanIds = (candidates: Task[], selectedIds: ReadonlySet<string>, carry: Task[]): string[] =>
  tomorrowPlanTasks(candidates, selectedIds, carry).map(task => task.id);

/** あしたの予定。選択がなければ自動の3件と、きょう手をつけなかった予定を返す。 */
export const selectTomorrowPlan = (
  tasks: Task[], resourceId: string, date: string, dailyScrumRecords: Record<string, DailyScrumRecord>,
  dailyLogs: DailyLog[], statusLogs: TaskStatusLog[],
): { date: string; tasks: Task[]; candidates: Task[]; carryIds: string[] } => {
  const planDate = nextWorkingDate(date);
  const candidates = selectTodayTasks(tasks, resourceId).active;
  const carry = carryOverTasks(tasks, resourceId, date, dailyScrumRecords, dailyLogs, statusLogs);
  const plannedIds = new Set(dailyScrumRecords[planDate]?.resourcePlans[resourceId]?.planTaskIds ?? []);
  return { date: planDate, tasks: tomorrowPlanTasks(candidates, plannedIds, carry), candidates, carryIds: carry.map(task => task.id) };
};

/** updateTask が asOfDate に記録した完了ログ、またはその日の実績から選ぶ。 */
export const selectCompletedTodayTasks = (
  tasks: Task[], resourceId: string, date: string, dailyLogs: DailyLog[], statusLogs: TaskStatusLog[],
): Task[] => {
  const recordedIds = new Set([
    ...statusLogs.filter(log => log.date === date && log.progress === 100 && log.remainingDuration === 0).map(log => log.taskId),
    ...dailyLogs.filter(log => log.date === date).map(log => log.taskId),
  ]);
  return ownLeafTasks(tasks, resourceId).filter(task => task.status === "done" && recordedIds.has(task.id));
};

/** 指定日までの実績・状態ログによる残り。各ビューで共用する。 */
export const remainingForDate = (task: Task, date: string, dailyLogs: DailyLog[], statusLogs: TaskStatusLog[]): number => {
  const latest = statusLogs.filter(log => log.taskId === task.id && log.date <= date)
    .sort((a, b) => b.date.localeCompare(a.date))[0];
  const consumed = sumWorkHours(dailyLogs.filter(log => log.taskId === task.id && log.date <= date && (!latest || log.date > latest.date)));
  return Math.max(0, roundWorkHours((latest ? latest.remainingDuration : task.duration) - consumed));
};

export const progressMessage = (estimate: number, actual: number, remaining: number, hoursPerDay: number): string => {
  const format = (value: number) => String(Math.round(value * 10) / 10);
  const excess = actual + remaining - estimate;
  return excess > 0
    ? `見積もりより約${format(excess)}時間多くかかる見込みです。`
    : `予定どおりです。あと約${format(remaining / hoursPerDay)}日で終わる見込みです。`;
};

/** 画面内の固定を優先し、対象外になった場合だけ先頭へ戻す。 */
export const selectTodayWorkspaceTasks = (tasks: Task[], resourceId: string, pinnedId: string | null) => {
  const selection = selectTodayTasks(tasks, resourceId);
  const current = ownLeafTasks(tasks, resourceId).find(task => task.id === pinnedId) ?? selection.active[0];
  const next = selection.active.filter(task => task.id !== current?.id);
  return { ...selection, current, next, blocked: selection.blocked.filter(task => task.id !== current?.id) };
};

export const hasTodayInput = (taskId: string, resourceId: string, date: string, dailyLogs: DailyLog[]): boolean =>
  dailyLogs.some(log => log.taskId === taskId && log.resourceId === resourceId && log.date === date);

/** 予定の現在位置より後ろだけを探し、先頭へは戻らない。 */
export const nextPlannedInputTask = (planned: Task[], currentId: string, resourceId: string, date: string, dailyLogs: DailyLog[]): Task | undefined => {
  const index = planned.findIndex(task => task.id === currentId);
  return index < 0 ? undefined : planned.slice(index + 1).find(task => !hasTodayInput(task.id, resourceId, date, dailyLogs));
};

export const initialOpenTaskId = (planned: Task[], other: Task[], resourceId: string, date: string, dailyLogs: DailyLog[]): string | null =>
  planned.find(task => !hasTodayInput(task.id, resourceId, date, dailyLogs))?.id ?? planned[0]?.id ?? other[0]?.id ?? null;

/** 進行中と選択日に完了した自分の末端作業のうち、時間がまだの作業。 */
export const missingInputTasks = (
  tasks: Task[], resourceId: string, date: string, dailyLogs: DailyLog[], statusLogs: TaskStatusLog[],
): Task[] => {
  const completedIds = new Set(selectCompletedTodayTasks(tasks, resourceId, date, dailyLogs, statusLogs).map(task => task.id));
  return ownLeafTasks(tasks, resourceId).filter(task => (task.status === "in_progress" || completedIds.has(task.id))
    && !hasTodayInput(task.id, resourceId, date, dailyLogs));
};

/** 進行中と選択日に完了した自分の末端作業について、時間の記入状況を返す。 */
export const todayInputStatus = (
  tasks: Task[], resourceId: string, date: string, dailyLogs: DailyLog[], statusLogs: TaskStatusLog[],
): string => {
  const completedIds = new Set(selectCompletedTodayTasks(tasks, resourceId, date, dailyLogs, statusLogs).map(task => task.id));
  const targets = ownLeafTasks(tasks, resourceId).filter(task => task.status === "in_progress" || completedIds.has(task.id));
  if (!targets.length) return "";
  const missing = missingInputTasks(tasks, resourceId, date, dailyLogs, statusLogs);
  return missing.length
    ? `かけた時間がまだの作業が ${missing.length} 件あります：${missing.map(task => getShortTaskPathName(task, tasks)).join("、")}`
    : "きょうの入力はそろっています。「③ あしたの予定と日報」で日報をコピーできます。";
};

/** 状態で動く朝会の列とは別に、担当者が決めた予定と予定外の実績を選ぶ。 */
export const selectTodayPlan = (
  tasks: Task[], resourceId: string, date: string,
  dailyScrumRecords: Record<string, DailyScrumRecord>, dailyLogs: DailyLog[], statusLogs: TaskStatusLog[],
): { fixed: boolean; planned: Task[]; unplanned: Task[]; candidates: Task[]; carryIds: string[] } => {
  const plan = dailyScrumRecords[date]?.resourcePlans[resourceId];
  const fixed = plan?.planTaskIds !== undefined;
  const own = ownLeafTasks(tasks, resourceId);
  const byId = new Map(own.map(task => [task.id, task]));
  const active = selectTodayTasks(tasks, resourceId).active;
  const carry = fixed ? [] : carryOverTasks(tasks, resourceId, previousWorkingDate(date), dailyScrumRecords, dailyLogs, statusLogs);
  const planned = fixed
    ? [...new Set(plan.planTaskIds)].flatMap(id => { const task = byId.get(id); return task ? [task] : []; })
    : defaultPlanTasks(active, carry);
  const plannedIds = new Set(planned.map(task => task.id));
  const recordedIds = new Set([
    ...dailyLogs.filter(log => log.date === date && log.resourceId === resourceId).map(log => log.taskId),
    ...statusLogs.filter(log => log.date === date).map(log => log.taskId),
  ]);
  const unplanned = fixed ? own.filter(task => !plannedIds.has(task.id) && recordedIds.has(task.id)) : [];
  const candidates = [...planned, ...active.filter(task => !plannedIds.has(task.id))];
  const candidateIds = new Set(candidates.map(task => task.id));
  candidates.push(...unplanned.filter(task => !candidateIds.has(task.id)));
  return { fixed, planned, unplanned, candidates, carryIds: carry.map(task => task.id) };
};

export const hasNewerStatusLog = (taskId: string, date: string, statusLogs: TaskStatusLog[]): boolean =>
  statusLogs.some(log => log.taskId === taskId && log.date > date);

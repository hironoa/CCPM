import { resolveFeverZone, type FeverZone, type FeverZoneThresholds } from "./feverZone.ts";
import type { CaseFeverMetrics } from "./scheduling/caseFeverMetrics.ts";
import { isTaskUnestimated } from "./estimateStatus.ts";
import { isWorkingDay } from "./scheduling/calendar.ts";
import { parseLocalDate, remainingForDate, toLocalDateStr } from "./todayTasks.ts";
import type { Countermeasure, DailyLog, Resource, Task, TaskStatusLog } from "./types.ts";

/** 残りが増えたときに「きょう」で選ぶ理由。朝会でそのまま読み上げる。 */
export const REMAINING_INCREASE_REASONS = ["見積もりが甘かった", "待ちが発生した", "割り込みが入った"] as const;

export const SIGNAL_LABEL: Record<FeverZone, string> = { safe: "緑", warning: "黄", danger: "赤" };

const shiftDate = (date: string, days: number): string => {
  const value = parseLocalDate(date);
  value.setDate(value.getDate() + days);
  return toLocalDateStr(value);
};

/** 朝会で確かめる「前の稼働日」。土日・祝日は飛ばす。 */
export const previousWorkingDate = (date: string): string => {
  let current = shiftDate(date, -1);
  for (let guard = 0; guard < 31 && !isWorkingDay(parseLocalDate(current)); guard++) current = shiftDate(current, -1);
  return current;
};

export interface RemainingIncrease {
  date: string;
  before: number;
  after: number;
  reason?: string;
}

/** その日に残りを報告し、前の日の終わりより増えていれば返す。報告のない日は遅れとして扱わない。 */
export const remainingIncreaseOn = (
  task: Task, date: string, dailyLogs: DailyLog[], statusLogs: TaskStatusLog[],
): RemainingIncrease | null => {
  const log = statusLogs.find(item => item.taskId === task.id && item.date === date);
  if (!log) return null;
  const before = remainingForDate(task, shiftDate(date, -1), dailyLogs, statusLogs);
  const after = remainingForDate(task, date, dailyLogs, statusLogs);
  if (after <= before + 0.005) return null;
  return { date, before, after, ...(log.remainingIncreaseReason ? { reason: log.remainingIncreaseReason } : {}) };
};

const formatNumber = (value: number): string => String(Math.round(value * 10) / 10);

/** 1日以上は日、それ未満は時間で読む。朝会で口に出しやすい単位にする。 */
export const formatWorkAmount = (hours: number, hoursPerDay: number): string =>
  hoursPerDay > 0 && hours >= hoursPerDay ? `${formatNumber(hours / hoursPerDay)}日` : `${formatNumber(hours)}時間`;

export const formatSignalSentence = (input: {
  zone: FeverZone; projectBuffer: number; consumedHours: number; ccProgress: number; workingHoursPerDay: number;
}): string => {
  const progress = `作業は${Math.round(Math.min(100, Math.max(0, input.ccProgress)))}%まで終わっています。`;
  if (input.projectBuffer <= 0) {
    return input.consumedHours > 0
      ? `余裕がないまま、${formatWorkAmount(input.consumedHours, input.workingHoursPerDay)}遅れています。${progress}`
      : `余裕はまだ使っていません。${progress}`;
  }
  const buffer = formatWorkAmount(input.projectBuffer, input.workingHoursPerDay);
  const consumed = formatWorkAmount(input.consumedHours, input.workingHoursPerDay);
  return input.consumedHours <= 0
    ? `余裕${buffer}は、まだ使っていません。${progress}`
    : `余裕${buffer}のうち${consumed}を使いました。${progress}`;
};

/** 注意・危険の案件を、危険から順に読む。同じ信号なら元の並びを保つ。 */
export const formatCaseSignalSentences = (
  metrics: readonly Pick<CaseFeverMetrics, "caseId" | "name" | "ccProgress" | "bufferConsumption">[],
  thresholds: FeverZoneThresholds,
): { caseId: string; zone: FeverZone; sentence: string }[] => metrics
  .map(item => ({ ...item, zone: resolveFeverZone({ ...item, thresholds }) }))
  .filter(item => item.zone !== "safe")
  .sort((a, b) => Number(b.zone === "danger") - Number(a.zone === "danger"))
  .map(item => ({ caseId: item.caseId, zone: item.zone,
    sentence: `${item.name}：${SIGNAL_LABEL[item.zone]}（余裕の ${Math.round(item.bufferConsumption)}% を使いました）` }));

export const SIGNAL_GUIDE: Record<FeverZone, string> = {
  safe: "余裕は十分です。対策は急ぎません。",
  warning: "余裕が減ってきました。対策を考えて用意します。",
  danger: "このままでは間に合いません。対策を実行します。",
};

export interface MeetingDelay {
  task: Task;
  increase: RemainingIncrease | null;
  /** 実績 + 残り が見積を超えている時間。超えていなければ 0。 */
  overrunHours: number;
  countermeasure?: Countermeasure;
}

export interface MeetingTrouble {
  key: string;
  task: Task;
  text: string;
  countermeasure?: Countermeasure;
}

export interface MeetingAgenda {
  reportDate: string;
  followUps: Countermeasure[];
  delays: MeetingDelay[];
  troubles: MeetingTrouble[];
  unestimated: Task[];
  unassigned: Task[];
  missingReporters: Resource[];
}

export interface MeetingAgendaInput {
  date: string;
  tasks: Task[];
  resources: Resource[];
  dailyLogs: DailyLog[];
  taskStatusLogs: TaskStatusLog[];
  countermeasures: Countermeasure[];
}

export const isCountermeasureOpen = (item: Countermeasure): boolean => item.doneDate === undefined;

/** 朝会で上から順に話す内容を、入力済みの記録だけから組み立てる。 */
export const buildMeetingAgenda = (input: MeetingAgendaInput): MeetingAgenda => {
  const { date, tasks, resources, dailyLogs, taskStatusLogs, countermeasures } = input;
  const reportDate = previousWorkingDate(date);
  const parents = new Set(tasks.map(task => task.parentId));
  const leaves = tasks.filter(task => task.type === "regular" && !parents.has(task.id));
  const open = leaves.filter(task => task.status !== "done");
  const openMeasures = countermeasures.filter(isCountermeasureOpen);
  const measureFor = (taskId: string) => openMeasures.find(item => item.taskId === taskId);

  // 前の朝会までに決めた対策。期限の近い順に確かめる。
  const followUps = openMeasures.filter(item => item.createdDate < date)
    .sort((a, b) => (a.dueDate ?? "9999-12-31").localeCompare(b.dueDate ?? "9999-12-31") || a.createdDate.localeCompare(b.createdDate));

  const delays = open.map((task): MeetingDelay => {
    // 朝会の日に入れた分も拾う。前日の入力がまだの人が、朝に入れることがあるため。
    const increase = remainingIncreaseOn(task, date, dailyLogs, taskStatusLogs)
      ?? remainingIncreaseOn(task, reportDate, dailyLogs, taskStatusLogs);
    const overrunHours = Math.max(0, Math.round(((task.actualDuration ?? 0) + (task.remainingDuration ?? task.duration) - task.duration) * 100) / 100);
    const countermeasure = measureFor(task.id);
    return { task, increase, overrunHours, ...(countermeasure ? { countermeasure } : {}) };
  }).filter(item => item.increase !== null || item.overrunHours > 0)
    // 全体の余裕に効く作業を先に、その中では超過の大きい順に話す。
    .sort((a, b) => Number(b.task.isCritical === true) - Number(a.task.isCritical === true)
      || b.overrunHours - a.overrunHours
      || (b.increase ? b.increase.after - b.increase.before : 0) - (a.increase ? a.increase.after - a.increase.before : 0));

  const troubles = open.flatMap((task): MeetingTrouble[] => {
    const countermeasure = measureFor(task.id);
    const withMeasure = (item: Omit<MeetingTrouble, "countermeasure">): MeetingTrouble =>
      ({ ...item, ...(countermeasure ? { countermeasure } : {}) });
    return [
      ...(task.status === "on_hold" ? [withMeasure({ key: `hold:${task.id}`, task, text: task.onHoldReason?.trim() || "理由は未入力" })] : []),
      ...(task.issues ?? []).filter(issue => issue.status === "active")
        .map(issue => withMeasure({ key: `issue:${task.id}:${issue.id}`, task, text: issue.text })),
    ];
  });

  // きのう進めるはずだった人。進行中の作業があるのに、時間も残りも入っていない。
  const reported = new Set<string>();
  const taskOwner = new Map(leaves.map(task => [task.id, task.resourceId]));
  for (const log of dailyLogs) if (log.date === reportDate) {
    const owner = log.resourceId ?? taskOwner.get(log.taskId);
    if (owner) reported.add(owner);
  }
  for (const log of taskStatusLogs) if (log.date === reportDate) {
    const owner = taskOwner.get(log.taskId);
    if (owner) reported.add(owner);
  }
  const working = new Set(open.filter(task => task.status === "in_progress" && task.resourceId).map(task => task.resourceId!));
  const missingReporters = resources.filter(resource => working.has(resource.id) && !reported.has(resource.id));

  return {
    reportDate, followUps, delays, troubles,
    unestimated: open.filter(isTaskUnestimated),
    unassigned: open.filter(task => !task.resourceId),
    missingReporters,
  };
};

/** 「残りが2日から4日に増えました。理由は「待ちが発生した」です。」の形にする。 */
export const formatDelaySentence = (delay: MeetingDelay, hoursPerDay: number): string => {
  const parts: string[] = [];
  if (delay.increase) {
    parts.push(`残りが${formatWorkAmount(delay.increase.before, hoursPerDay)}から${formatWorkAmount(delay.increase.after, hoursPerDay)}に増えました。`);
    parts.push(delay.increase.reason ? `理由は「${delay.increase.reason}」です。` : "理由はまだ聞いていません。");
  }
  if (delay.overrunHours > 0) parts.push(`見積もりより${formatWorkAmount(delay.overrunHours, hoursPerDay)}多くかかる見込みです。`);
  return parts.join("");
};

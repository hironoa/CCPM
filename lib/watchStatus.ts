import type { FeverZone } from "./feverZone.ts";
import { isTaskUnestimated } from "./estimateStatus.ts";
import { buildMeetingAgenda, isCountermeasureOpen, previousWorkingDate, SIGNAL_LABEL, type MeetingAgendaInput } from "./meetingAgenda.ts";
import { isWorkingDay } from "./scheduling/calendar.ts";
import { parseLocalDate, toLocalDateStr } from "./todayTasks.ts";
import type { Task } from "./types.ts";

export const WATCH_RULES = { historyDays: 10, redStreakDays: 2, horizonDays: 14, minEstimatedRatio: 0.5 } as const;

export interface WatchSignal { date: string; zone: FeverZone }
export interface WatchReason { type: "unaddressed-danger" | "escalation" | "unestimated"; text: string }

export const recentWorkingDates = (date: string, count: number): string[] => {
  let current = isWorkingDay(parseLocalDate(date)) ? date : previousWorkingDate(date);
  const dates: string[] = [];
  for (let i = 0; i < count; i++) {
    dates.push(current);
    current = previousWorkingDate(current);
  }
  return dates.reverse();
};

export const estimatedRatioAhead = (tasks: Task[], date: string, horizonDays: number): number | null => {
  const horizon = parseLocalDate(date);
  horizon.setDate(horizon.getDate() + horizonDays);
  const end = toLocalDateStr(horizon);
  const parents = new Set(tasks.map(task => task.parentId));
  const ahead = tasks.filter(task => task.type === "regular" && !parents.has(task.id) && task.status !== "done"
    && (task.status === "in_progress" || (task.startDate !== undefined && toLocalDateStr(task.startDate) <= end)));
  return ahead.length ? ahead.filter(task => !isTaskUnestimated(task)).length / ahead.length : null;
};

const horizonText = () => `この先${WATCH_RULES.horizonDays / 7}週間`;

export const buildWatchStatus = (input: MeetingAgendaInput & { signals: WatchSignal[] }) => {
  const { signals } = input;
  const currentZone = signals.at(-1)?.zone ?? null;
  let streak = 0;
  for (let i = signals.length - 1; i >= 0 && signals[i].zone === currentZone; i--) streak++;
  const unaddressedDelays = buildMeetingAgenda(input).delays.filter(item => !item.countermeasure).length;
  const open = input.countermeasures.filter(isCountermeasureOpen);
  const escalations = open.filter(item => item.escalated === true);
  const estimatedRatio = estimatedRatioAhead(input.tasks, input.date, WATCH_RULES.horizonDays);
  const reasons: WatchReason[] = [];
  if (currentZone === "danger" && streak >= WATCH_RULES.redStreakDays && (unaddressedDelays > 0 || open.length === 0)) {
    reasons.push({ type: "unaddressed-danger", text: `赤が${streak}営業日続いていて、${unaddressedDelays > 0
      ? `対策のない遅れが${unaddressedDelays}件あります。` : "対策がまだ書かれていません。"}` });
  }
  if (escalations.length) reasons.push({ type: "escalation", text: `リーダーが上に相談したいことを${escalations.length}件書いています。` });
  if (estimatedRatio !== null && estimatedRatio < WATCH_RULES.minEstimatedRatio) {
    reasons.push({ type: "unestimated", text: `${horizonText()}の計画は、${Math.round(estimatedRatio * 100)}%しか時間が決まっていません。` });
  }
  return { signals, currentZone, streak, unaddressedDelays, openCountermeasures: open.length, escalations, estimatedRatio, reasons, needsAttention: reasons.length > 0 };
};

export const formatWatchSignalSentence = (signals: WatchSignal[]): string => {
  if (!signals.length) return "信号の履歴はまだありません。";
  const zone = signals[signals.length - 1].zone;
  let streak = 0;
  for (let i = signals.length - 1; i >= 0 && signals[i].zone === zone; i--) streak++;
  const current = zone === "safe" && streak === signals.length ? "ずっと緑です。"
    : streak > 1 ? `いまは${SIGNAL_LABEL[zone]}で、${streak}日続いています。` : `いまは${SIGNAL_LABEL[zone]}です。`;
  return `直近${signals.length}営業日。${current}`;
};

export const formatWatchPlanSentence = (ratio: number | null): string => ratio === null
  ? `${horizonText()}に始まる作業はありません。`
  : `${horizonText()}の計画は、${Math.round(ratio * 100)}%の時間が決まっています。`;

export const formatWatchCountermeasureSentence = (status: { openCountermeasures: number; unaddressedDelays: number }): string =>
  // 遅れも対策も無いときに「まだ書かれていません」と言うと、手を打っていないように読めてしまう。
  status.openCountermeasures === 0 && status.unaddressedDelays === 0 ? "対策が要る遅れはありません。" : [
    status.openCountermeasures > 0 ? `リーダーが対策を${status.openCountermeasures}件書いています。` : "対策はまだ書かれていません。",
    status.unaddressedDelays > 0 ? `対策のない遅れが${status.unaddressedDelays}件あります。` : "",
  ].join("");

export const formatWatchRulesSentence = (): string => `出番になるのは、赤が${WATCH_RULES.redStreakDays}営業日続いて対策がないとき、リーダーが「上に相談する」を選んだとき、${horizonText()}の計画で時間の決まった作業が${Math.round(WATCH_RULES.minEstimatedRatio * 100)}%を下回ったときです。`;

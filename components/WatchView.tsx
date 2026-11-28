"use client";

import { useMemo } from "react";
import { useStore } from "@/lib/store";
import { cn } from "@/lib/utils";
import { resolveFeverZone, type FeverZone } from "@/lib/feverZone";
import { getFeverMetricsAtDate } from "@/lib/scheduling/feverMetrics";
import { parseLocalDate, toLocalDateStr } from "@/lib/todayTasks";
import { SIGNAL_LABEL } from "@/lib/meetingAgenda";
import {
  buildWatchStatus, recentWorkingDates, WATCH_RULES, formatWatchSignalSentence,
  formatWatchPlanSentence, formatWatchCountermeasureSentence, formatWatchRulesSentence,
} from "@/lib/watchStatus";

const signalClass: Record<FeverZone, string> = { safe: "text-emerald-700", warning: "text-amber-600", danger: "text-red-600" };

export default function WatchView() {
  const { tasks, resources, dailyLogs, taskStatusLogs, countermeasures, projectStartDate,
    workingHoursPerDay, bufferConfig, feverZones, currentProjectName } = useStore();
  const date = toLocalDateStr(new Date());
  const today = parseLocalDate(date);
  const dateLabel = `${today.getMonth() + 1}月${today.getDate()}日（${["日", "月", "火", "水", "木", "金", "土"][today.getDay()]}）`;
  const status = useMemo(() => {
    const start = toLocalDateStr(projectStartDate);
    const days = recentWorkingDates(date, WATCH_RULES.historyDays).filter(day => day >= start);
    // 休日に始めたばかりで稼働日がまだ無いときも、朝会と同じ「いま」の信号は出す。
    const signals = (days.length ? days : [date]).map(day => {
        const fever = getFeverMetricsAtDate(
          { tasks, resources, projectStartDate, workingHoursPerDay, bufferConfig }, dailyLogs, taskStatusLogs, day,
        );
        return { date: day, zone: resolveFeverZone({ ccProgress: fever.ccProgress, bufferConsumption: fever.bufferConsumption, thresholds: feverZones }) };
      });
    return buildWatchStatus({ date, signals, tasks, resources, dailyLogs, taskStatusLogs, countermeasures });
  }, [date, tasks, resources, dailyLogs, taskStatusLogs, countermeasures, projectStartDate, workingHoursPerDay, bufferConfig, feverZones]);

  return <div className="h-full min-w-0 overflow-y-auto p-4 text-slate-800 sm:p-8">
    {!tasks.some(task => task.type === "regular") ? <p>まだ計画がありません。</p> : <div className="min-w-0 max-w-4xl space-y-6">
      <header className="space-y-2">
        <h1 className="text-xl font-bold">{status.needsAttention ? `出番が${status.reasons.length}件あります` : "見守るだけで大丈夫です"}</h1>
        <p className="text-sm text-slate-500">{dateLabel}　{currentProjectName}</p>
      </header>
      <section aria-label="信号" className="flex flex-wrap items-center gap-4 border-t border-slate-200 pt-5">
        <div className="flex gap-1">{status.signals.map(signal => {
          const value = parseLocalDate(signal.date);
          const label = `${value.getMonth() + 1}/${value.getDate()} ${SIGNAL_LABEL[signal.zone]}`;
          return <span key={signal.date} title={label} aria-label={label} role="img"
            className={cn("inline-block h-3 w-3 bg-current", signalClass[signal.zone])} />;
        })}</div>
        <p className="leading-8">{formatWatchSignalSentence(status.signals)}</p>
      </section>
      {status.needsAttention ? status.reasons.map(reason => <section key={reason.type} className="space-y-3 border-t border-slate-200 pt-5">
        <h2 className="font-medium">{reason.text}</h2>
        {reason.type === "escalation" && <ul className="space-y-3">{status.escalations.map(item => <li key={item.id} className="break-words">{item.action}</li>)}</ul>}
      </section>) : <section className="space-y-3 border-t border-slate-200 pt-5">
        <p>{formatWatchCountermeasureSentence(status)}</p>
        <p>{formatWatchPlanSentence(status.estimatedRatio)}</p>
      </section>}
      <p className="border-t border-slate-200 pt-5 text-xs text-slate-500">{formatWatchRulesSentence()}</p>
    </div>}
  </div>;
}

"use client";

import { useEffect, useMemo, useState } from "react";
import { useStore } from "@/lib/store";
import { cn } from "@/lib/utils";
import { type FeverZone } from "@/lib/feverZone";
import { parseLocalDate, toLocalDateStr } from "@/lib/todayTasks";
import { SIGNAL_LABEL } from "@/lib/meetingAgenda";
import {
  formatWatchSignalSentence,
  formatWatchPlanSentence, formatWatchCountermeasureSentence, formatWatchRulesSentence,
} from "@/lib/watchStatus";

import { storageManager } from "@/lib/storage";
import { buildProjectWatch, buildSavedProjectWatch, hydrateWatchProject, loadWatchProjectData, sortWatchRows, type ProjectWatchStatus, type WatchProject, type WatchRow } from "@/lib/watchProject";

// ほかのプロジェクトを読み直す間隔。開いているプロジェクトの同期と同じく、急がない。
const WATCH_REFRESH_MS = 60_000;

const signalClass: Record<FeverZone, string> = { safe: "text-emerald-700", warning: "text-amber-600", danger: "text-red-600" };

// 先行関係が循環しているなど、集計できない保存データがありうる。その1件だけを
// 「読み込めませんでした」にして、ほかのプロジェクトは出し続ける。
const watchOrNull = (project: WatchProject, date: string, saved = false): ProjectWatchStatus | null => {
  try {
    // 開いているプロジェクトはストアが再計算済み。保存データは再計算してから集計する。
    return saved ? buildSavedProjectWatch(project, date) : buildProjectWatch(project, date);
  } catch {
    return null;
  }
};

function ProjectWatch({ row, current }: { row: WatchRow; current: boolean }) {
  const { status } = row;
  return <article className="space-y-5 border-t border-slate-200 pt-5">
    <header className="flex flex-wrap items-baseline justify-between gap-2">
      <h2 className="font-medium">{row.name}{current && <span className="ml-2 text-xs font-normal text-slate-500">（いま開いているプロジェクト）</span>}</h2>
      {status && <p className={cn("text-sm", status.needsAttention && "text-red-600")}>{status.needsAttention ? "出番です" : "見守るだけで大丈夫です"}</p>}
    </header>
    {row.state === "loading" ? <p>読み込み中です</p> : row.state === "error" ? <p>読み込めませんでした</p>
      : row.state === "empty" ? <p>まだ計画がありません。</p> : status && <>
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
        <h3 className="font-medium">{reason.text}</h3>
        {reason.type === "escalation" && <ul className="space-y-3">{status.escalations.map(item => <li key={item.id} className="break-words">{item.action}</li>)}</ul>}
      </section>) : <section className="space-y-3 border-t border-slate-200 pt-5">
        <p>{formatWatchCountermeasureSentence(status)}</p>
        <p>{formatWatchPlanSentence(status.estimatedRatio)}</p>
      </section>}
    </>}
  </article>;
}

export default function WatchView() {
  const { tasks, resources, dailyLogs, taskStatusLogs, countermeasures, projectStartDate,
    workingHoursPerDay, bufferConfig, feverZones, projects, currentProjectId, currentProjectName } = useStore();
  const date = toLocalDateStr(new Date());
  const today = parseLocalDate(date);
  const dateLabel = `${today.getMonth() + 1}月${today.getDate()}日（${["日", "月", "火", "水", "木", "金", "土"][today.getDay()]}）`;
  const projectIds = JSON.stringify(projects.map(project => project.id));
  const loadKey = JSON.stringify([projectIds, currentProjectId]);
  const [loaded, setLoaded] = useState<{ key: string; projects: Record<string, WatchProject | null> } | null>(null);
  // 開いたままでも、ほかの人がほかのプロジェクトに保存した相談や進捗を拾う。
  // 画面に戻ったときと、一定の間隔で読み直す。読み直しの間は前の結果を出したままにする。
  const [refreshTick, setRefreshTick] = useState(0);
  useEffect(() => {
    const refresh = () => { if (document.visibilityState === "visible") setRefreshTick(tick => tick + 1); };
    const timer = window.setInterval(refresh, WATCH_REFRESH_MS);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);
  useEffect(() => {
    let cancelled = false;
    const ids: string[] = JSON.parse(projectIds);
    const adapter = storageManager.getAdapter();
    void Promise.all(ids.filter(id => id !== currentProjectId).map(async id => {
      try {
        return [id, hydrateWatchProject(await loadWatchProjectData(adapter, id))] as const;
      } catch {
        return [id, null] as const;
      }
    })).then(entries => {
      if (!cancelled) setLoaded({ key: loadKey, projects: Object.fromEntries(entries) });
    });
    return () => { cancelled = true; };
  }, [projectIds, currentProjectId, loadKey, refreshTick]);

  const current = useMemo(() => ({ tasks, status: watchOrNull({ tasks, resources, dailyLogs, taskStatusLogs, countermeasures,
    projectStartDate, workingHoursPerDay, bufferConfig, feverZones }, date) }),
  [date, tasks, resources, dailyLogs, taskStatusLogs, countermeasures, projectStartDate, workingHoursPerDay, bufferConfig, feverZones]);
  const rows = useMemo(() => {
    const list = projects.some(project => project.id === currentProjectId) || !currentProjectId ? projects
      : [...projects, { id: currentProjectId, name: currentProjectName ?? "" }];
    return sortWatchRows(list.map((project): WatchRow => {
      if (project.id === currentProjectId) {
        if (!current.tasks.some(task => task.type === "regular")) return { ...project, state: "empty", status: null };
        return { ...project, state: current.status ? "ready" : "error", status: current.status };
      }
      if (loaded?.key !== loadKey) return { ...project, state: "loading", status: null };
      const data = loaded.projects[project.id];
      if (!data) return { ...project, state: "error", status: null };
      if (!data.tasks.some(task => task.type === "regular")) return { ...project, state: "empty", status: null };
      const status = watchOrNull(data, date, true);
      return { ...project, state: status ? "ready" : "error", status };
    }));
  }, [projects, currentProjectId, currentProjectName, current, loaded, loadKey, date]);
  const attention = rows.filter(row => row.status?.needsAttention);
  // 読み込みが済むまで、また読めないものがある間は「どのプロジェクトも大丈夫」と言い切らない。
  const pending = rows.some(row => row.state === "loading");
  const failed = rows.some(row => row.state === "error");
  // 1件だけのときも、出番の有無を判定できていない状態を「大丈夫」と言わない。
  const only = rows.length === 1 ? rows[0] : null;
  const headline = only
    ? attention.length ? `出番が${attention[0].status?.reasons.length}件あります`
      : only.state === "error" ? "読み込めませんでした" : only.state === "empty" ? "まだ計画がありません"
        : only.state === "loading" ? "読み込み中です" : "見守るだけで大丈夫です"
    : attention.length ? `出番のあるプロジェクトが${attention.length}件あります`
      : pending ? "ほかのプロジェクトを読み込んでいます"
        : failed ? "読み込めたプロジェクトは、見守るだけで大丈夫です" : "どのプロジェクトも、見守るだけで大丈夫です";

  return <div className="h-full min-w-0 overflow-y-auto p-4 text-slate-800 sm:p-8">
    <div className="min-w-0 max-w-4xl space-y-6">
      <header className="space-y-2">
        <h1 className="text-xl font-bold">{headline}</h1>
        <p className="text-sm text-slate-500">{dateLabel}</p>
      </header>
      {rows.map(row => <ProjectWatch key={row.id} row={row} current={row.id === currentProjectId} />)}
      <p className="border-t border-slate-200 pt-5 text-xs text-slate-500">{formatWatchRulesSentence()}</p>
    </div>
  </div>;
}

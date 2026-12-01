"use client";

import { useMemo, useState } from "react";
import { useStore } from "@/lib/store";
import type { Countermeasure, Task } from "@/lib/types";
import { monthlyWorkSummary, formatMeetingWorkHours } from "@/lib/workHours";
import { cn } from "@/lib/utils";
import { TaskLabel } from "@/components/TaskLabel";
import { getShortTaskPathName } from "@/lib/taskPath";
import { resolveFeverZone, type FeverZone } from "@/lib/feverZone";
import { getCaseFeverMetricsAtDate } from "@/lib/scheduling/caseFeverMetrics";
import { getFeverMetricsAtDate } from "@/lib/scheduling/feverMetrics";
import { parseLocalDate, toLocalDateStr } from "@/lib/todayTasks";
import {
  buildMeetingAgenda, formatCaseSignalSentences, formatDelaySentence, formatSignalSentence, isCountermeasureOpen,
  SIGNAL_GUIDE, SIGNAL_LABEL,
} from "@/lib/meetingAgenda";

const inputClass = "w-full min-w-0 border-b border-slate-300 bg-transparent py-2 text-slate-800 outline-none focus:border-blue-600";
const primaryButton = "rounded-md bg-blue-600 px-4 py-2 text-white hover:bg-blue-700";
const textButton = "text-blue-600 hover:underline disabled:text-slate-400 disabled:no-underline";
const signalClass: Record<FeverZone, string> = { safe: "text-emerald-700", warning: "text-amber-600", danger: "text-red-600" };
const VISIBLE_DELAYS = 3;

const shortDate = (date: string): string => {
  const value = parseLocalDate(date);
  return `${value.getMonth() + 1}/${value.getDate()}`;
};
const longDate = (date: string): string => {
  const value = parseLocalDate(date);
  return `${value.getMonth() + 1}月${value.getDate()}日（${["日", "月", "火", "水", "木", "金", "土"][value.getDay()]}）`;
};

function CountermeasureLine({ item, taskName }: { item: Countermeasure; taskName?: string }) {
  return <span className="break-words">
    {item.action}
    {item.escalated && <span className="ml-2 text-sm text-slate-500">上に相談</span>}
    <span className="text-slate-500">（{[item.owner || "担当は未定", item.dueDate ? `${shortDate(item.dueDate)} まで` : "期限は未定"].join("、")}）</span>
    {taskName && <span className="block text-xs text-slate-500">{taskName}</span>}
  </span>;
}

function CountermeasureForm({ taskId, date, defaultOwner, onDone }: {
  taskId?: string; date: string; defaultOwner?: string; onDone: () => void;
}) {
  const resources = useStore(state => state.resources);
  const addCountermeasure = useStore(state => state.addCountermeasure);
  const [action, setAction] = useState("");
  const [owner, setOwner] = useState(defaultOwner ?? "");
  const [dueDate, setDueDate] = useState("");
  const [escalated, setEscalated] = useState(false);
  const [error, setError] = useState("");
  const listId = `meeting-owners-${taskId ?? "general"}`;
  const submit = () => {
    if (!action.trim()) { setError("何をするかを入れてください。"); return; }
    addCountermeasure({ taskId, action, owner, dueDate: dueDate || undefined, createdDate: date, escalated });
    onDone();
  };
  return <form className="mt-3 max-w-2xl space-y-3" onSubmit={event => { event.preventDefault(); submit(); }}>
    <label className="block space-y-1"><span className="block text-sm font-medium">何をする</span>
      <input autoFocus className={inputClass} value={action} aria-invalid={Boolean(error)}
        onChange={event => { setAction(event.target.value); setError(""); }}
        onKeyDown={event => { if (event.key === "Escape") { event.preventDefault(); onDone(); } }} />
    </label>
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <label className="block space-y-1"><span className="block text-sm font-medium">誰が</span>
        <input className={inputClass} list={listId} value={owner} onChange={event => setOwner(event.target.value)} />
        <datalist id={listId}>{resources.map(resource => <option key={resource.id} value={resource.name} />)}</datalist>
      </label>
      <label className="block space-y-1"><span className="block text-sm font-medium">いつまでに</span>
        <input type="date" className={inputClass} value={dueDate} min={date} onChange={event => setDueDate(event.target.value)} />
      </label>
    </div>
    <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={escalated} onChange={event => setEscalated(event.target.checked)} />上に相談する</label>
    {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
    <p className="text-xs text-slate-500">打てる手の例：人を足す、順番を入れ替える、範囲を減らす、上に相談する</p>
    <div className="flex flex-wrap items-center gap-5 text-sm">
      <button type="submit" className={primaryButton}>対策を記録する</button>
      <button type="button" className={textButton} onClick={onDone}>やめる</button>
    </div>
  </form>;
}

/** 対策が書かれていればそれを、なければ書く入口を出す。 */
function CountermeasureSlot({ task, countermeasure, date, urgent, formKey, openForm, setOpenForm }: {
  task: Task; countermeasure?: Countermeasure; date: string; urgent: boolean;
  formKey: string; openForm: string | null; setOpenForm: (key: string | null) => void;
}) {
  const resources = useStore(state => state.resources);
  if (countermeasure) return <p className="mt-2 text-sm"><span className="text-slate-500">対策：</span><CountermeasureLine item={countermeasure} /></p>;
  if (openForm === formKey) return <CountermeasureForm taskId={task.id} date={date}
    defaultOwner={resources.find(resource => resource.id === task.resourceId)?.name} onDone={() => setOpenForm(null)} />;
  return <p className="mt-2 flex flex-wrap items-center gap-4 text-sm">
    <span className={urgent ? "font-medium text-amber-700" : "text-slate-500"}>対策がまだありません</span>
    <button type="button" className={cn(textButton, urgent && primaryButton)} onClick={() => setOpenForm(formKey)}>対策を書く</button>
  </p>;
}

function MeetingBody() {
  const store = useStore();
  const { tasks, resources, dailyLogs, nonTaskLogs, taskStatusLogs, countermeasures, projectStartDate, workingHoursPerDay, bufferConfig, feverZones } = store;
  const today = toLocalDateStr(new Date());
  const [date, setDate] = useState(today);
  const [openForm, setOpenForm] = useState<string | null>(null);
  const [showAllDelays, setShowAllDelays] = useState(false);
  const moveDate = (direction: number) => {
    const next = parseLocalDate(date);
    next.setDate(next.getDate() + direction);
    const value = toLocalDateStr(next);
    if (value > today) return;
    setDate(value); setOpenForm(null); setShowAllDelays(false);
  };
  const fever = useMemo(() => getFeverMetricsAtDate(
    { tasks, resources, projectStartDate, workingHoursPerDay, bufferConfig }, dailyLogs, taskStatusLogs, date,
  ), [tasks, resources, projectStartDate, workingHoursPerDay, bufferConfig, dailyLogs, taskStatusLogs, date]);
  const caseSignals = useMemo(() => formatCaseSignalSentences(getCaseFeverMetricsAtDate(
    { tasks, resources, projectStartDate, workingHoursPerDay, bufferConfig }, dailyLogs, taskStatusLogs, date,
  ), feverZones), [tasks, resources, projectStartDate, workingHoursPerDay, bufferConfig, dailyLogs, taskStatusLogs, date, feverZones]);
  const zone = resolveFeverZone({ ccProgress: fever.ccProgress, bufferConsumption: fever.bufferConsumption, thresholds: feverZones });
  const agenda = useMemo(() => buildMeetingAgenda({ date, tasks, resources, dailyLogs, taskStatusLogs, countermeasures }),
    [date, tasks, resources, dailyLogs, taskStatusLogs, countermeasures]);
  const resourceName = (task: Task) => resources.find(resource => resource.id === task.resourceId)?.name ?? "担当なし";
  const taskName = (id?: string) => {
    const task = id ? tasks.find(item => item.id === id) : undefined;
    return task ? getShortTaskPathName(task, tasks) : undefined;
  };
  const doneToday = countermeasures.filter(item => item.doneDate === date);
  const urgent = zone !== "safe";
  const delays = showAllDelays ? agenda.delays : agenda.delays.slice(0, VISIBLE_DELAYS);
  const capacityWarnings = resources.flatMap(resource => {
    const summary = monthlyWorkSummary({ resource, date, tasks, dailyLogs, nonTaskLogs });
    return summary && (summary.atRisk || summary.exceeded) ? [{ resource, summary }] : [];
  }).sort((a, b) => Number(b.summary.exceeded) - Number(a.summary.exceeded));
  const hasWork = tasks.some(task => task.type === "regular");

  return <div className="min-w-0 max-w-4xl space-y-6">
    <div className="flex flex-wrap items-center gap-4">
      <h1 className="text-xl font-bold">朝会</h1>
      <button type="button" className={textButton} onClick={() => moveDate(-1)}>前の日</button>
      <span>{longDate(date)}</span>
      <button type="button" className={textButton} disabled={date >= today} onClick={() => moveDate(1)}>次の日</button>
    </div>
    {date < today && <p className="text-sm text-slate-500">過去の日を表示しています。作業の状態と対策は、いまの内容です。</p>}

    {!hasWork ? <section className="space-y-3 border-t border-slate-200 pt-5">
      <p className="text-slate-600">まだ作業がありません。先に計画を作ります。</p>
      <button type="button" className={textButton} onClick={() => store.setActiveView("wbs")}>作業の一覧へ</button>
    </section> : <>
      <section aria-label="信号" className="border-t border-slate-200 pt-5">
        <p className="text-lg leading-8">
          <span className={cn("mr-3 font-bold", signalClass[zone])}>{SIGNAL_LABEL[zone]}</span>
          {formatSignalSentence({ zone, projectBuffer: fever.projectBuffer, consumedHours: fever.consumedHours, ccProgress: fever.ccProgress, workingHoursPerDay })}
        </p>
        {caseSignals.map(item => <p key={item.caseId} className={cn("mt-1 text-sm", signalClass[item.zone])}>{item.sentence}</p>)}
        <p className="mt-1 text-sm text-slate-500">{SIGNAL_GUIDE[zone]}</p>
      </section>

      <section className="border-t border-slate-200 pt-5">
        <h2 className="mb-3 font-medium">1　決めた対策は済んだか</h2>
        {agenda.followUps.length === 0 && doneToday.length === 0 && <p className="text-sm text-slate-500">確かめる対策はありません。</p>}
        <ul className="space-y-4">
          {agenda.followUps.map(item => <li key={item.id} className="min-w-0">
            <CountermeasureLine item={item} taskName={taskName(item.taskId)} />
            {item.dueDate !== undefined && item.dueDate < date && <span className="ml-2 text-sm text-amber-700">期限を過ぎています</span>}
            <span className="mt-1 flex flex-wrap gap-5 text-sm">
              <button type="button" className={textButton} onClick={() => store.setCountermeasureDone(item.id, date)}>済んだ</button>
              <button type="button" className={textButton} onClick={() => store.deleteCountermeasure(item.id)}>この対策をやめる</button>
            </span>
          </li>)}
          {doneToday.map(item => <li key={item.id} className="min-w-0 text-slate-500">
            <CountermeasureLine item={item} taskName={taskName(item.taskId)} />
            <span className="ml-2 text-sm">済み</span>
            <button type="button" className={cn(textButton, "ml-4 text-sm")} onClick={() => store.setCountermeasureDone(item.id, null)}>まだだった</button>
          </li>)}
        </ul>
      </section>

      <section className="border-t border-slate-200 pt-5">
        <h2 className="mb-3 font-medium">2　遅れている作業</h2>
        {agenda.delays.length === 0 ? <p className="text-sm text-slate-500">遅れている作業はありません。</p> : <ul className="space-y-5">
          {delays.map(delay => <li key={delay.task.id} className="min-w-0">
            <p className="break-words font-medium"><TaskLabel task={delay.task} /><span className="ml-2 font-normal text-slate-500">（{resourceName(delay.task)}）</span></p>
            {delay.task.isCritical && <p className="text-xs text-slate-500">遅れると全体が遅れる作業</p>}
            <p className="mt-1 text-sm text-slate-700">{formatDelaySentence(delay, workingHoursPerDay)}</p>
            <CountermeasureSlot task={delay.task} countermeasure={delay.countermeasure} date={date} urgent={urgent}
              formKey={`delay:${delay.task.id}`} openForm={openForm} setOpenForm={setOpenForm} />
          </li>)}
        </ul>}
        {agenda.delays.length > VISIBLE_DELAYS && <button type="button" className={cn(textButton, "mt-4 text-sm")} aria-expanded={showAllDelays}
          onClick={() => setShowAllDelays(value => !value)}>{showAllDelays ? "畳む" : `ほか ${agenda.delays.length - VISIBLE_DELAYS} 件を表示`}</button>}
      </section>

      <section className="border-t border-slate-200 pt-5">
        <h2 className="mb-3 font-medium">3　困りごと</h2>
        {agenda.troubles.length === 0 ? <p className="text-sm text-slate-500">いまのところありません。</p> : <ul className="space-y-5">
          {agenda.troubles.map(trouble => <li key={trouble.key} className="min-w-0">
            <p className="break-words"><span className="text-slate-500">{resourceName(trouble.task)}：</span>{trouble.text}</p>
            <p className="break-words text-xs text-slate-500">{getShortTaskPathName(trouble.task, tasks)}</p>
            <CountermeasureSlot task={trouble.task} countermeasure={trouble.countermeasure} date={date} urgent={false}
              formKey={trouble.key} openForm={openForm} setOpenForm={setOpenForm} />
          </li>)}
        </ul>}
      </section>

      <section className="border-t border-slate-200 pt-5">
        <h2 className="mb-3 font-medium">4　計画の穴</h2>
        {agenda.unestimated.length === 0 && agenda.unassigned.length === 0 ? <p className="text-sm text-slate-500">時間と担当は、すべて決まっています。</p> : <>
          <ul className="space-y-2 text-sm">
            {agenda.unestimated.length > 0 && <li className="break-words">時間が仮のままの作業が {agenda.unestimated.length} 件あります。
              <span className="block text-slate-500">{agenda.unestimated.slice(0, 5).map(task => getShortTaskPathName(task, tasks)).join("、")}{agenda.unestimated.length > 5 ? " ほか" : ""}</span></li>}
            {agenda.unassigned.length > 0 && <li className="break-words">担当が決まっていない作業が {agenda.unassigned.length} 件あります。
              <span className="block text-slate-500">{agenda.unassigned.slice(0, 5).map(task => getShortTaskPathName(task, tasks)).join("、")}{agenda.unassigned.length > 5 ? " ほか" : ""}</span></li>}
          </ul>
          <button type="button" className={cn(textButton, "mt-3 text-sm")} onClick={() => store.setActiveView("wbs")}>計画で決める</button>
        </>}
      </section>

      <section className="border-t border-slate-200 pt-5">
        <h2 className="mb-3 font-medium">5　入力がそろっているか</h2>
        <p className="text-sm text-slate-700">{agenda.missingReporters.length === 0
          ? `前の稼働日（${shortDate(agenda.reportDate)}）の入力がない人はいません。`
          : `前の稼働日（${shortDate(agenda.reportDate)}）の入力がまだの人：${agenda.missingReporters.map(resource => resource.name).join("、")}`}</p>
        {capacityWarnings.length > 0 && <div className="mt-4 space-y-2 text-sm">
          <h3 className="font-medium">稼働時間が上限を超えそうな人</h3>
          {capacityWarnings.map(({ resource, summary }) => <p key={resource.id}
            className={summary.exceeded ? signalClass.danger : signalClass.warning}>{formatMeetingWorkHours(resource.name, summary)}</p>)}
        </div>}
      </section>

      <section className="border-t border-slate-200 pt-5">
        <h2 className="mb-3 font-medium">きょう決めた対策</h2>
        {openForm === "general" ? <CountermeasureForm date={date} onDone={() => setOpenForm(null)} />
          : <button type="button" className={cn(textButton, "text-sm")} onClick={() => setOpenForm("general")}>作業に結びつかない対策を書く</button>}
        {countermeasures.some(item => isCountermeasureOpen(item) && item.createdDate >= date) && <ul className="mt-4 space-y-3 text-sm">
          {countermeasures.filter(item => isCountermeasureOpen(item) && item.createdDate >= date).map(item => <li key={item.id} className="min-w-0">
            <CountermeasureLine item={item} taskName={taskName(item.taskId)} />
            <button type="button" className={cn(textButton, "ml-4")} onClick={() => store.deleteCountermeasure(item.id)}>取り消す</button>
          </li>)}
        </ul>}
        <p className="mt-3 text-xs text-slate-500">きょう書いた対策は、次の朝会の最初に「済んだか」を確かめます。</p>
      </section>
    </>}
  </div>;
}

export default function MorningMeetingView() {
  const currentProjectId = useStore(state => state.currentProjectId);
  return <div className="h-full min-w-0 overflow-y-auto p-4 text-slate-800 sm:p-8">
    <MeetingBody key={currentProjectId} />
  </div>;
}

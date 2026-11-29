"use client";

import { useEffect, useRef, useState } from "react";
import { useStore, type Task } from "@/lib/store";
import { cn } from "@/lib/utils";
import { resolveTodayResourceId, selectTodayResource } from "@/lib/todayResource";
import { deriveQuantityRemaining, quantityDoneForDate, quantityPace, quantityProgressUpdates } from "@/lib/quantityProgress";
import { resolveDurationDraft } from "@/lib/durationInput";
import { buildDailyReport, commentsForDate } from "@/lib/dailyReport";
import { ensureTodayPlanFixed, setTodayPlan, changeTodayTaskStatus, setTomorrowPlan, updateTodayDailyLog } from "@/lib/todayActions";
import { formatWorkAmount, REMAINING_INCREASE_REASONS, remainingIncreaseOn } from "@/lib/meetingAgenda";
import { missingResultDates } from "@/lib/missingResults";
import { monthlyWorkSummary, formatTodayWorkHours } from "@/lib/workHours";
import { taskGoal, initialTodayScene, type TodayScene, hasNewerStatusLog, selectTodayPlan, selectTomorrowPlan, tomorrowPlanIds, selectNextInputTask, hasTodayInput, todayInputStatus, selectTodayWorkspaceTasks, ownLeafTasks, parseLocalDate, progressMessage, remainingForDate, selectCompletedTodayTasks, selectTodayTasks, toLocalDateStr } from "@/lib/todayTasks";

const inputClass = "w-full min-w-0 rounded-md border border-slate-300 bg-white px-3 py-2 text-slate-800 outline-none focus:border-blue-600";
const primaryButton = "rounded-md bg-blue-600 px-4 py-2 text-white hover:bg-blue-700";
const textButton = "text-blue-600 hover:underline disabled:text-slate-400 disabled:no-underline";

// WBS/Gantt と同じ共有編集中フラグ。フォーカス終了・作業/日付切替・画面離脱で解除する。
function useEditingGuard(entityType: string, entityIds: string, field: string) {
  const focused = useRef(false);
  const begin = () => {
    focused.current = true;
    for (const id of entityIds.split(",").filter(Boolean)) useStore.getState().beginSharedEditing(entityType, id, field);
  };
  const end = () => {
    if (!focused.current) return;
    focused.current = false;
    for (const id of entityIds.split(",").filter(Boolean)) useStore.getState().endSharedEditing(entityType, id, field);
  };
  useEffect(() => () => {
    if (focused.current) {
      for (const id of entityIds.split(",").filter(Boolean)) useStore.getState().endSharedEditing(entityType, id, field);
      focused.current = false;
    }
  }, [entityType, entityIds, field]);
  return { begin, end };
}

function DurationField({ label, value, hoursPerDay, taskId, field, logIds, autoFocus, commitUnchanged, onCommit }: {
  label: string; value: number | undefined; hoursPerDay: number; taskId: string;
  field: "remainingDuration" | "actualDuration"; logIds?: string; autoFocus?: boolean; commitUnchanged?: boolean; onCommit: (value: number) => void | boolean;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const edited = useRef(false);
  const guard = useEditingGuard("task", taskId, field);
  const logsGuard = useEditingGuard("dailyLog", logIds ?? "", "hours");
  const commit = () => {
    const result = resolveDurationDraft(draft ?? "", value ?? 0, hoursPerDay, {
      allowZero: true, resetValue: 0, edited: edited.current,
    });
    const wasEdited = edited.current;
    edited.current = false;
    setDraft(null);
    if (result.kind === "invalid") setError("時間を読み取れませんでした。8h、2d、半日などで入力してください。");
    else {
      setError("");
      if (result.kind === "update") setSaved(onCommit(result.value) !== false);
      else if (wasEdited && commitUnchanged) onCommit(value ?? 0);
    }
    guard.end();
    logsGuard.end();
  };
  return <label className="block space-y-2">
    <span className="block font-medium">{label}</span>
    <span className="flex items-center gap-2">
    <input autoFocus={autoFocus} aria-invalid={Boolean(error)} aria-label={label} className={inputClass}
      value={draft ?? (value === undefined ? "" : String(value))} placeholder="例：8、8h、2d、0.5人日、半日"
      onFocus={() => { guard.begin(); logsGuard.begin(); }}
      onChange={event => { edited.current = true; setSaved(false); setDraft(event.target.value); }} onBlur={commit}
      onKeyDown={event => {
        if (event.nativeEvent.isComposing) return;
        if (event.key === "Enter") { event.preventDefault(); event.currentTarget.blur(); }
        if (event.key === "Escape") {
          event.preventDefault(); edited.current = false; setDraft(null); setError(""); event.currentTarget.blur();
        }
      }} />
    <span className="shrink-0 text-sm text-slate-500">時間</span>
    </span>
    {saved && <span role="status" className="block text-xs text-slate-500">記録しました</span>}
    {error && <span role="alert" className="block text-sm text-red-600">{error}</span>}
  </label>;
}

function QuantityField({ label, value, suffix, taskId, field, commitUnchanged, onCommit }: {
  label: string; value: number; suffix?: string; taskId: string;
  field: "quantityDone" | "quantityTotal"; commitUnchanged?: boolean; onCommit: (value: number) => void | boolean;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const edited = useRef(false);
  const guard = useEditingGuard("task", taskId, field);
  const commit = () => {
    if (edited.current) {
      const text = (draft ?? "").normalize("NFKC").trim();
      const number = Number(text);
      if (!/^\d+$/.test(text) || !Number.isSafeInteger(number) || (field === "quantityTotal" && number === 0)) {
        setError(field === "quantityTotal" ? "正の整数を入力してください。" : "0以上の整数を入力してください。");
      } else {
        setError("");
        if (number !== value || commitUnchanged) {
          const success = onCommit(number) !== false;
          setSaved(success && number !== value);
        }
      }
    }
    edited.current = false; setDraft(null); guard.end();
  };
  return <label className="block space-y-2"><span className="block font-medium">{label}</span>
    <span className="flex items-center gap-2"><input className={inputClass} inputMode="numeric" aria-label={label}
      aria-invalid={Boolean(error)} value={draft ?? String(value)} onFocus={guard.begin}
      onChange={event => { edited.current = true; setSaved(false); setDraft(event.target.value); }} onBlur={commit}
      onKeyDown={event => {
        if (event.nativeEvent.isComposing) return;
        if (event.key === "Escape") { edited.current = false; setDraft(null); setError(""); event.currentTarget.blur(); }
        if (event.key === "Enter") { event.preventDefault(); event.currentTarget.blur(); }
      }} /><span className="shrink-0 text-sm text-slate-500">{suffix}</span></span>
    {saved && <span role="status" className="block text-xs text-slate-500">記録しました</span>}
    {error && <span role="alert" className="text-sm text-red-600">{error}</span>}
  </label>;
}

function GoalField({ taskId, taskName, date, resourceId, label, placeholder, onBeforeSave, onSaved }: {
  taskId: string; taskName: string; date: string; resourceId: string; label: string; placeholder: string;
  onBeforeSave?: () => void; onSaved?: () => void;
}) {
  const value = useStore(state => taskGoal(state.dailyScrumRecords, date, resourceId, taskId));
  const [draft, setDraft] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const edited = useRef(false);
  const guard = useEditingGuard("dailyScrumRecord", date, `goals.${resourceId}-${taskId}`);
  const commit = () => {
    const goal = (draft ?? value).trim();
    if (edited.current && goal !== taskGoal(useStore.getState().dailyScrumRecords, date, resourceId, taskId)) {
      onBeforeSave?.();
      useStore.getState().updateDailyScrumGoal(date, resourceId, taskId, goal);
      setSaved(true);
      onSaved?.();
    }
    edited.current = false; setDraft(null); guard.end();
  };
  return <label className="mt-2 ml-6 block space-y-1 text-sm">
    <span>{label}</span>
    <input className={inputClass} aria-label={`${taskName}の目標`} placeholder={placeholder}
      value={draft ?? value} onFocus={guard.begin}
      onChange={event => { edited.current = true; setSaved(false); setDraft(event.target.value); }} onBlur={commit}
      onKeyDown={event => {
        if (event.nativeEvent.isComposing) return;
        if (event.key === "Enter") { event.preventDefault(); event.currentTarget.blur(); }
        if (event.key === "Escape") {
          event.preventDefault(); edited.current = false; setDraft(null); event.currentTarget.blur();
        }
      }} />
    {saved && <span role="status" className="block text-xs text-slate-500">記録しました</span>}
  </label>;
}

function TaskEditor({ task, date, resourceId, waiting, primary, onNotice, onCompleted, onPin, onNext, onFinishInput, onBeforeInput, pastDate, goal }: {
  task: Task; date: string; resourceId: string; waiting: boolean; primary: boolean;
  onNotice: (text: string) => void; onCompleted: (taskId: string) => void;
  onPin?: () => void; onNext?: () => void; onFinishInput?: () => void;
  onBeforeInput?: () => void; pastDate: boolean; goal?: string;
}) {
  const store = useStore();
  const { dailyLogs, taskStatusLogs, workingHoursPerDay } = store;
  const [showInputs, setShowInputs] = useState(false);
  const [showRemaining, setShowRemaining] = useState(false);
  const [progressNotice, setProgressNotice] = useState("");
  const [commentSaved, setCommentSaved] = useState(false);
  const done = quantityDoneForDate(task, date, taskStatusLogs);
  const quantityHistory = taskStatusLogs.filter(log => log.taskId === task.id && log.date <= date);
  const previousDone = quantityHistory.filter(log => log.date < date && log.quantityDone !== undefined)
    .sort((a, b) => b.date.localeCompare(a.date))[0]?.quantityDone ?? 0;
  const pace = quantityPace(quantityHistory);
  const actual = task.actualDuration ?? 0;
  const derived = deriveQuantityRemaining(done, task.quantityTotal ?? 0, actual, task.duration);
  const unit = task.quantityUnit || "件";
  const isDone = task.status === "done";
  const increase = isDone ? null : remainingIncreaseOn(task, date, dailyLogs, taskStatusLogs);
  const quantityFinished = task.quantityTotal !== undefined && done >= task.quantityTotal;
  const newerStatus = hasNewerStatusLog(task.id, date, taskStatusLogs);
  const recordedDay = parseLocalDate(date);
  const remaining = remainingForDate(task, date, dailyLogs, taskStatusLogs);
  const logs = dailyLogs.filter(log => log.taskId === task.id && log.date === date && log.resourceId === resourceId);
  const hours = logs.length ? logs.reduce((sum, log) => sum + log.hours, 0) : undefined;
  const collapsedInputs = task.status === "todo" && hours === undefined && !pastDate && !showInputs;
  const inputNextPrimary = Boolean(onFinishInput) && hours !== undefined && !quantityFinished;
  const reportProgress = () => {
    const latest = useStore.getState();
    const updatedTask = latest.tasks.find(item => item.id === task.id);
    if (!updatedTask) return;
    const actual = updatedTask.quantityTotal !== undefined ? updatedTask.actualDuration ?? 0
      : latest.dailyLogs.filter(log => log.taskId === task.id && log.date <= date).reduce((sum, log) => sum + log.hours, 0);
    const remaining = remainingForDate(updatedTask, date, latest.dailyLogs, latest.taskStatusLogs);
    const pace = quantityPace(latest.taskStatusLogs.filter(log => log.taskId === task.id && log.date <= date));
    const message = updatedTask.quantityTotal !== undefined && updatedTask.status !== "done" && (updatedTask.quantityDone ?? 0) >= updatedTask.quantityTotal
      ? "全部終わりました。『終わった』を押してください。"
      : updatedTask.quantityTotal !== undefined && pace !== null && pace > 0
      ? `1日あたり ${Number(pace.toFixed(2))} ${updatedTask.quantityUnit || "件"}のペースです。あと約 ${Math.ceil(Math.max(0, updatedTask.quantityTotal - (updatedTask.quantityDone ?? 0)) / pace)} 日で終わる見込みです。`
      : progressMessage(updatedTask.duration, actual, remaining, latest.workingHoursPerDay);
    setProgressNotice(message);
    onNotice(message);
    if (updatedTask.status === "done") onCompleted(task.id);
  };
  const [showReason, setShowReason] = useState(false);
  const [reason, setReason] = useState(task.onHoldReason ?? "");
  const [comment, setComment] = useState("");
  const [reasonError, setReasonError] = useState("");
  const reasonEdited = useRef(false);
  const commentDraft = useRef("");
  const reasonGuard = useEditingGuard("task", task.id, "onHoldReason");
  const commentGuard = useEditingGuard("task", task.id, "comments");
  const saveRemaining = (value: number) => {
    if (value === remaining && (task.quantityTotal === undefined || task.remainingOverridden === true)) return false;
    onBeforeInput?.();
    useStore.getState().updateTask(task.id, { remainingDuration: value, asOfDate: date });
    reportProgress();
  };
  const hold = (text: string) => {
    if (!text.trim()) { setReasonError("困っている理由をひとこと入れてください。"); return; }
    reasonEdited.current = false;
    onBeforeInput?.();
    changeTodayTaskStatus(useStore.getState(), task.id, date, "on_hold", text.trim());
    reasonGuard.end();
    setShowReason(false); setReasonError("");
    onNotice("困っていることを記録しました。上部の「元に戻す」または入力欄の外で Ctrl+Z で戻せます。");
  };
  const saveComment = () => {
    const text = commentDraft.current.trim();
    if (text) { onBeforeInput?.(); store.addTaskComment(task.id, text); setCommentSaved(true); }
    commentDraft.current = ""; setComment(""); commentGuard.end();
  };
  return <div className="min-w-0 space-y-6 py-4">
    <div>
      {(!isDone || onNext) && <h3 className="break-words text-xl font-bold text-slate-800">{task.name}
        {hours !== undefined && <span className="ml-2 text-xs font-normal text-slate-500">入力済み</span>}
      </h3>}
      {goal && <p className="break-words text-sm text-slate-600">きょうの目標：{goal}</p>}
      {isDone && onNext && <div className="mt-3 space-y-3">
        <p>この作業は終わりました。</p>
        <button type="button" className={primaryButton} onClick={onNext}>次の作業へ</button>
      </div>}
      {onPin && <button type="button" className={cn(textButton, "mt-3 text-sm")} onClick={onPin}>この作業を『いまやること』にする</button>}
      {task.isCritical && <p className="mt-1 text-xs text-slate-500">遅れると全体が遅れる作業</p>}
      {waiting && task.status === "todo" && <p className="mt-1 text-sm text-slate-500">前の作業待ち</p>}
      {task.status === "on_hold" && <p className="mt-2 text-sm text-slate-600">{task.onHoldReason || "理由は未入力"}</p>}
    </div>
    {collapsedInputs && <button type="button" className={cn(textButton, "text-sm")} onClick={() => setShowInputs(true)}>時間や残りを入れる</button>}
    {!collapsedInputs && <>
    {task.quantityTotal !== undefined && <div className="space-y-3">
      <QuantityField label="きょうまでにいくつ終わりましたか" value={done} suffix={`/ ${task.quantityTotal} ${unit}`}
        taskId={task.id} field="quantityDone" commitUnchanged={task.remainingOverridden === true} onCommit={value => {
          const latest = useStore.getState();
          const current = latest.tasks.find(item => item.id === task.id);
          if (!current) return false;
          const updates = quantityProgressUpdates(current, value, date, latest.taskStatusLogs);
          if (!updates) return false;
          onBeforeInput?.();
          useStore.getState().updateTask(task.id, updates); reportProgress();
        }} />
      <p className="text-xs text-slate-500">きのうまで {previousDone} {unit}</p>
      {!isDone && quantityFinished && <p role="status" className="text-sm text-blue-700">全部終わりました。『終わった』を押してください。</p>}
      {derived !== null && !quantityFinished && !isDone && <p className="text-xs text-slate-500">残りは約 {remaining} 時間（1件あたり {Number((done > 0 && actual > 0 ? actual / done : task.duration / task.quantityTotal).toFixed(2))} 時間）
        <button type="button" className={`${textButton} ml-3`} onClick={() => setShowRemaining(value => !value)}>残り時間を直す</button>
      </p>}
      {!quantityFinished && !isDone && <p className="text-xs text-slate-500">{pace !== null && pace > 0
        ? `1日あたり ${Number(pace.toFixed(2))} ${unit}のペースです。あと約 ${Math.ceil(Math.max(0, task.quantityTotal - done) / pace)} 日で終わる見込みです。`
        : progressMessage(task.duration, actual, remaining, workingHoursPerDay)}</p>}
      {done > task.quantityTotal && <>
        <p role="alert" className="text-sm text-amber-700">全体の件数より多くなっています。全体の件数を見直してください。</p>
        <QuantityField label="全体の件数" value={task.quantityTotal} suffix={unit} taskId={task.id} field="quantityTotal"
          onCommit={value => { onBeforeInput?.(); useStore.getState().updateTask(task.id, { quantityTotal: value }); }} />
      </>}
    </div>}
    {task.quantityTotal === undefined && newerStatus && <p className="text-xs text-slate-500">残りは、もっと新しい日に記録してあります。この日は時間だけ入れてください。</p>}
    {(!isDone && task.quantityTotal === undefined && !newerStatus || task.quantityTotal !== undefined && showRemaining && !quantityFinished) && <div className="space-y-3">
      <DurationField label={pastDate && task.quantityTotal === undefined ? "いま、あとどれくらいで終わりそうですか" : "あとどれくらいで終わりそうですか"} value={remaining} taskId={task.id}
        field="remainingDuration" hoursPerDay={workingHoursPerDay} commitUnchanged={task.quantityTotal !== undefined && task.remainingOverridden !== true} onCommit={saveRemaining} />
      {pastDate && task.quantityTotal === undefined && <p className="text-xs text-slate-500">{recordedDay.getMonth() + 1}/{recordedDay.getDate()} の日付で記録します。</p>}
      <div className="flex flex-wrap gap-4 text-sm">
        {[0.5, 1, 2, 3].map(days => <button key={days} type="button" className={textButton}
          onClick={() => saveRemaining(days * workingHoursPerDay)}>{days === 0.5 ? "半日" : `${days}日`}</button>)}
      </div>
    </div>}
    {increase && <div className="space-y-2" role="group" aria-label="残りが増えた理由">
      <p className="text-sm text-slate-700">残りが{formatWorkAmount(increase.before, workingHoursPerDay)}から{formatWorkAmount(increase.after, workingHoursPerDay)}に増えました。理由を選んでください。</p>
      <div className="flex flex-wrap gap-4 text-sm">
        {REMAINING_INCREASE_REASONS.map(reason => <button key={reason} type="button" aria-pressed={increase.reason === reason}
          className={cn(textButton, increase.reason === reason && "font-bold text-slate-800 underline")}
          onClick={() => { onBeforeInput?.(); store.setRemainingIncreaseReason(task.id, date, increase.reason === reason ? null : reason); }}>{reason}</button>)}
      </div>
      <p className="text-xs text-slate-500">{increase.reason ? "あしたの朝会で、この理由が読み上げられます。" : "選んだ理由は、あしたの朝会でリーダーが対策を決める手がかりになります。"}</p>
    </div>}
    <div className="border-t border-slate-200 pt-5">
      <DurationField autoFocus={isDone} label={pastDate ? "この日にかけた時間" : "きょうかけた時間"} value={hours} taskId={task.id} field="actualDuration"
        logIds={logs.map(log => log.id).join(",")} hoursPerDay={workingHoursPerDay}
        onCommit={value => {
          onBeforeInput?.();
          updateTodayDailyLog(useStore.getState, task.id, date, value, logs[0]?.startTime, resourceId);
          reportProgress();
        }} />
    </div>
    </>}
    {!isDone && progressNotice && <p role="status" className="text-sm text-blue-700">{progressNotice}</p>}
    {isDone ? <button type="button" className={textButton}
      onClick={() => { onBeforeInput?.(); changeTodayTaskStatus(useStore.getState(), task.id, date, "in_progress"); }}>終わっていなかった（やり直す）</button>
      : <div className="flex flex-wrap gap-5 text-sm">
      {task.status === "todo" && <button type="button" className={cn(textButton, primary && !inputNextPrimary && !quantityFinished && primaryButton)}
        onClick={() => { onBeforeInput?.(); changeTodayTaskStatus(useStore.getState(), task.id, date, "in_progress"); }}>始める</button>}
      {task.status === "on_hold" && <button type="button" className={cn(textButton, primary && !inputNextPrimary && !quantityFinished && primaryButton)}
        onClick={() => { onBeforeInput?.(); changeTodayTaskStatus(useStore.getState(), task.id, date, "in_progress"); }}>再開する</button>}
      <button type="button" className={cn(textButton, (quantityFinished || primary && !inputNextPrimary && task.status === "in_progress") && primaryButton)} onClick={() => {
        onBeforeInput?.();
        changeTodayTaskStatus(useStore.getState(), task.id, date, "done");
        onCompleted(task.id);
        onNotice(`「${task.name}」が終わりました。上部の「元に戻す」または入力欄の外で Ctrl+Z で戻せます。`);
      }}>終わった</button>
      <button type="button" className={textButton} onClick={() => setShowReason(value => !value)}>{task.status === "on_hold" ? "理由を直す" : "困っている"}</button>
    </div>}
    {!isDone && showReason && <div className="space-y-3 border-t border-slate-200 pt-5">
      <label className="block">どんなことで困っていますか
        <input className={inputClass} value={reason} onFocus={reasonGuard.begin}
          onChange={event => { reasonEdited.current = true; setReason(event.target.value); }}
          onBlur={() => { if (reasonEdited.current) hold(reason); reasonGuard.end(); }}
          onKeyDown={event => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === "Enter") { event.preventDefault(); hold(reason); }
            if (event.key === "Escape") {
              event.preventDefault(); reasonEdited.current = false; setReason(task.onHoldReason ?? "");
              reasonGuard.end(); setReasonError(""); setShowReason(false);
            }
          }} />
      </label>
      <div className="flex flex-wrap gap-3 text-sm">
        {["返事を待っている", "やり方が分からない", "別の作業が入った"].map(text => <button type="button" key={text} className={textButton}
          onMouseDown={event => event.preventDefault()} onClick={() => hold(text)}>{text}</button>)}
      </div>
      {reasonError && <p role="alert" className="text-sm text-red-600">{reasonError}</p>}
      <button type="button" className={textButton} onMouseDown={event => event.preventDefault()} onClick={() => hold(reason)}>理由を記録する</button>
    </div>}
    {!collapsedInputs && <div className="border-t border-slate-200 pt-5">
      <label className="block">ひとこと（困りごと、学んだこと、なんでも）
        <textarea rows={2} className={inputClass} value={comment} onFocus={commentGuard.begin}
          onChange={event => { setCommentSaved(false); commentDraft.current = event.target.value; setComment(event.target.value); }}
          onBlur={saveComment} onKeyDown={event => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); event.currentTarget.blur(); }
            if (event.key === "Escape") {
              event.preventDefault(); commentDraft.current = ""; setComment(""); event.currentTarget.blur();
            }
          }} />
      </label>
      {commentSaved && <p role="status" className="text-xs text-slate-500">記録しました</p>}
      <p className="text-xs text-slate-500">Enter または欄の外を押すと記録します。Shift+Enter で改行できます。コメントは投稿した日の日報に入ります。</p>
    </div>}
    {!isDone && onNext && (onFinishInput || hours !== undefined) && <div className="border-t border-slate-200 pt-5">
      {onFinishInput ? <button type="button" className={cn(textButton, inputNextPrimary && primaryButton)} onClick={onFinishInput}>入力を終えて次の作業へ</button>
        : hours !== undefined && <p className="text-sm text-slate-500">ほかに入力がまだの作業はありません。</p>}
    </div>}
  </div>;
}

function NonTaskHoursField({ resourceId, date }: { resourceId: string; date: string }) {
  const logs = useStore(state => state.nonTaskLogs);
  const setNonTaskHours = useStore(state => state.setNonTaskHours);
  const log = logs.find(log => log.resourceId === resourceId && log.date === date);
  const value = log?.noWork ? undefined : log?.hours;
  const [draft, setDraft] = useState<string | null>(null);
  const cancelled = useRef(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");
  return <label className="block text-sm text-slate-700">会議やレビューなど、作業以外にかけた時間は
    <input type="number" aria-invalid={Boolean(error)} min={0} step="0.01" aria-label="作業以外の時間"
      className={cn(inputClass, "mx-2 w-20")} value={draft ?? (value === undefined ? "" : String(value))}
      onChange={event => { cancelled.current = false; setSaved(false); setError(""); setDraft(event.target.value); }}
      onBlur={event => {
        if (event.currentTarget.validity.badInput) setError("0以上の時間を入力してください。");
        else if (!cancelled.current && draft !== null) {
          const hours = draft.trim() ? Number(draft) : null;
          if (hours !== null && (!Number.isFinite(hours) || hours < 0)) setError("0以上の時間を入力してください。");
          else if (hours !== (value ?? null)) {
            setNonTaskHours(resourceId, date, hours); setSaved(true);
          }
        }
        setDraft(null);
      }}
      onKeyDown={event => {
        if (event.nativeEvent.isComposing) return;
        if (event.key === "Enter") { event.preventDefault(); event.currentTarget.blur(); }
        if (event.key === "Escape") { cancelled.current = true; setDraft(null); event.currentTarget.blur(); }
      }} />時間
    {saved && <span role="status" className="block text-xs text-slate-500">記録しました</span>}
    {error && <span role="alert" className="block text-sm text-red-600">{error}</span>}
  </label>;
}

function TodayWorkspace({ resourceId, onSwitchPerson }: { resourceId: string; onSwitchPerson: () => void }) {
  const store = useStore();
  const { tasks, resources, dailyLogs, taskStatusLogs, dailyScrumRecords, nonTaskLogs, undoRevision } = store;
  const [date, setDate] = useState(() => toLocalDateStr(new Date()));
  const [expanded, setExpanded] = useState<string | null>(null);
  const [showAllNext, setShowAllNext] = useState(false);
  const [showAllToday, setShowAllToday] = useState(false);
  const [showAllTomorrow, setShowAllTomorrow] = useState(false);
  const [showMissing, setShowMissing] = useState(false);
  const [showAllMissing, setShowAllMissing] = useState(false);
  const [notice, setNoticeState] = useState({ text: "", revision: undoRevision });
  const setNotice = (text: string) => setNoticeState({ text, revision: useStore.getState().undoRevision });
  const [copyMessage, setCopyMessage] = useState("");
  const reportRef = useRef<HTMLTextAreaElement>(null);
  const today = toLocalDateStr(new Date());
  const [pinnedId, setPinnedId] = useState<string | null>(() => selectTodayTasks(tasks, resourceId).active[0]?.id ?? null);
  const currentSectionRef = useRef<HTMLElement>(null);
  const scrollAfterPin = useRef(false);
  useEffect(() => {
    if (scrollAfterPin.current) {
      scrollAfterPin.current = false;
      currentSectionRef.current?.scrollIntoView({ block: "start" });
    }
  }, [pinnedId]);
  const { current, next: unsortedNext, blocked, waitingTaskIds } = selectTodayWorkspaceTasks(tasks, resourceId, pinnedId);
  // 対象外・空の固定を解決して保持し、次の並び替えや Undo で対象が戻っても切り替えない。
  if (pinnedId !== (current?.id ?? null)) setPinnedId(current?.id ?? null);
  const todayPlan = selectTodayPlan(tasks, resourceId, date, dailyScrumRecords, dailyLogs, taskStatusLogs);
  const [selectedScene, setScene] = useState<TodayScene>(() => initialTodayScene({
    date, today, planFixed: todayPlan.fixed, hasCandidates: todayPlan.candidates.length > 0,
  }));
  // 開いたまま日付をまたぐと「朝」は過去の日を指す。予定は当日しか直せないので「作業中」として扱う。
  const scene: TodayScene = selectedScene === "morning" && date !== today ? "work" : selectedScene;
  const workspaceRef = useRef<HTMLDivElement>(null);
  const changeScene = (value: TodayScene) => {
    setScene(value); setExpanded(null);
    workspaceRef.current?.scrollIntoView({ block: "start" });
  };
  const todayPlannedIds = new Set(todayPlan.planned.map(task => task.id));
  const next = [...unsortedNext].sort((a, b) => Number(todayPlannedIds.has(b.id)) - Number(todayPlannedIds.has(a.id)));
  const collapsedToday = todayPlan.candidates.filter((task, index) => index < 5 || todayPlannedIds.has(task.id));
  const visibleToday = showAllToday ? todayPlan.candidates : collapsedToday;
  const beforeInput = () => {
    if (date === today) ensureTodayPlanFixed(useStore.getState(), resourceId, date, todayPlan.planned.map(task => task.id));
  };
  const nextInputTask = selectNextInputTask(next, resourceId, date, dailyLogs);
  const inputStatus = todayInputStatus(tasks, resourceId, date, dailyLogs, taskStatusLogs);
  const completed = selectCompletedTodayTasks(tasks, resourceId, date, dailyLogs, taskStatusLogs).filter(task => task.id !== current?.id);
  const plan = selectTomorrowPlan(tasks, resourceId, date, dailyScrumRecords, dailyLogs, taskStatusLogs);
  const plannedIds = new Set(plan.tasks.map(task => task.id));
  const collapsedTomorrow = plan.candidates.filter((task, index) => index < 5 || plannedIds.has(task.id));
  const visibleTomorrow = showAllTomorrow ? plan.candidates : collapsedTomorrow;
  const planDay = parseLocalDate(plan.date);
  const visibleNext = showAllNext ? next : next.slice(0, 5);
  const expandedTask = [...visibleNext, ...blocked].find(task => task.id === expanded);
  const primaryTaskId = expandedTask?.id ?? current?.id ?? blocked[0]?.id;
  const comments = commentsForDate(ownLeafTasks(tasks, resourceId), date);
  const report = buildDailyReport({ date, resourceId, resourceName: resources.find(resource => resource.id === resourceId)?.name ?? "", tasks, dailyLogs, taskStatusLogs, dailyScrumRecords, nonTaskLogs, resources });
  const resource = resources.find(item => item.id === resourceId);
  const summary = resource ? monthlyWorkSummary({ resource, date, tasks, dailyLogs, nonTaskLogs }) : null;
  const missingDates = missingResultDates({ resourceId, today, projectStartDate: store.projectStartDate, tasks, dailyLogs, nonTaskLogs });
  const noWork = nonTaskLogs.some(log => log.resourceId === resourceId && log.date === date && log.noWork);
  const goToDate = (value: string) => {
    const currentToday = toLocalDateStr(new Date());
    if (value > currentToday) return;
    const latest = useStore.getState();
    const selectedPlan = selectTodayPlan(latest.tasks, resourceId, value, latest.dailyScrumRecords, latest.dailyLogs, latest.taskStatusLogs);
    setScene(initialTodayScene({ date: value, today: currentToday, planFixed: selectedPlan.fixed, hasCandidates: selectedPlan.candidates.length > 0 }));
    setShowMissing(false);
    setPinnedId(selectTodayTasks(latest.tasks, resourceId).active[0]?.id ?? null);
    setDate(value); setExpanded(null); setShowAllNext(false); setShowAllTomorrow(false); setShowAllToday(false); setShowAllMissing(false); setNotice(""); setCopyMessage("");
  };
  const moveDate = (direction: number) => {
    const nextDate = parseLocalDate(date);
    nextDate.setDate(nextDate.getDate() + direction);
    goToDate(toLocalDateStr(nextDate));
  };
  const editor = (task: Task) => <TaskEditor key={`${task.id}:${date}:${undoRevision}`} task={task} date={date} resourceId={resourceId}
    goal={taskGoal(dailyScrumRecords, date, resourceId, task.id)} pastDate={date < today} onBeforeInput={beforeInput}
    onPin={task.id !== current?.id ? () => { scrollAfterPin.current = true; setPinnedId(task.id); setExpanded(null); } : undefined}
    onNext={task.id === current?.id ? () => { setPinnedId((nextInputTask ?? next[0])?.id ?? null); setExpanded(null); } : undefined}
    onFinishInput={task.id === current?.id && nextInputTask ? () => {
      scrollAfterPin.current = true; setPinnedId(nextInputTask.id); setExpanded(null);
      setNotice(`「${task.name}」の入力を終えました。`);
    } : undefined}
    onCompleted={id => { if (id !== current?.id) setExpanded(id); }} waiting={waitingTaskIds.includes(task.id)} primary={primaryTaskId === task.id} onNotice={setNotice} />;
  return <div ref={workspaceRef} className="min-w-0 space-y-6">
    <div className="flex flex-wrap items-center gap-4">
      <h1 className="text-xl font-bold">きょう</h1>
      <span className="text-sm text-slate-500">{resources.find(resource => resource.id === resourceId)?.name}</span>
      <button type="button" className={`${textButton} text-sm`} onClick={onSwitchPerson}>別の人に切り替える</button>
      <button type="button" className={textButton} onClick={() => moveDate(-1)}>前の日</button>
      <span>{date.replaceAll("-", "/")}</span>
      <button type="button" className={textButton} disabled={date >= today} onClick={() => moveDate(1)}>次の日</button>
    </div>
    {date < today && <p className="text-sm text-slate-500">過去の日を表示しています。作業の状態とあしたの予定は、いまの内容です。</p>}
    {notice.text && notice.revision === undoRevision && <p role="status" className="text-sm text-blue-700">{notice.text}</p>}
    <div role="tablist" aria-label="入力する場面" className="flex flex-wrap gap-5 text-sm">
      {([
        ["morning", "朝：予定を決める"],
        ["work", "作業中：実績を入れる"],
        ["closing", "帰る前：あしたと日報"],
      ] as const).filter(([value]) => value !== "morning" || date >= today).map(([value, label]) =>
        <button key={value} type="button" role="tab" aria-selected={scene === value}
          className={cn(textButton, scene === value && "font-bold text-slate-800 underline")}
          onClick={() => changeScene(value)}>{label}</button>)}
    </div>
    {missingDates.length > 0 && <div>
      <p className="text-sm text-slate-700">実績がまだの日が {missingDates.length} 日あります。
        <button type="button" className={cn(textButton, "ml-3")} aria-expanded={showMissing}
          onClick={() => setShowMissing(value => !value)}>見る</button>
      </p>
      {showMissing && <>
      <ul className="mt-2 space-y-2 text-sm">{(showAllMissing ? missingDates : missingDates.slice(0, 5)).map(day => {
        const missingDay = parseLocalDate(day);
        const label = `${missingDay.getMonth() + 1}/${missingDay.getDate()}`;
        return <li key={day} className="flex flex-wrap gap-4">
          <button type="button" className={textButton} onClick={() => goToDate(day)}>{label}（{["日", "月", "火", "水", "木", "金", "土"][missingDay.getDay()]}）</button>
          <button type="button" className={textButton} onClick={() => {
            store.setNoWorkDay(resourceId, day, true);
            setNotice(`${label} を作業なしにしました。上部の「元に戻す」で戻せます。`);
          }}>この日は作業なし</button>
        </li>;
      })}</ul>
      {missingDates.length > 5 && <button type="button" className={cn(textButton, "mt-2 text-sm")} aria-expanded={showAllMissing}
        onClick={() => setShowAllMissing(value => !value)}>{showAllMissing ? "畳む" : `ほか ${missingDates.length - 5} 日を表示`}</button>}
      </>}
    </div>}
    {scene === "morning" && <div className="max-w-3xl space-y-6">
        <section className="border-t border-slate-200 pt-5">
          <h2 className="mb-3 font-medium">きょうの予定</h2>
          <p className="text-xs text-slate-500">{todayPlan.fixed
            ? "きょうやる作業です。変えるときはチェックを直してください。朝会のボードにも出ます。"
            : todayPlan.carryIds.length > 0
              ? "まだ選んでいないので、進行中の作業と始められる順の候補に、前の日に手をつけなかった作業を加えて出しています。"
              : "まだ選んでいないので、進行中の作業と、始められる順の候補を出しています。"}</p>
          <ul className="my-3 space-y-4">
            {visibleToday.map(task => <li key={task.id} className="min-w-0">
              <label className="flex items-start gap-2 text-sm break-words">
                <input type="checkbox" className="mt-1" checked={todayPlannedIds.has(task.id)} onChange={event => {
                  const selected = new Set(todayPlannedIds);
                  if (event.target.checked) selected.add(task.id);
                  else selected.delete(task.id);
                  setTodayPlan(useStore.getState(), resourceId, date, [...selected], todayPlan.planned.map(task => task.id));
                  setNotice("きょうの予定を直しました。");
                }} />
                <span>{task.name}{!todayPlan.fixed && todayPlan.carryIds.includes(task.id) &&
                  <span className="ml-2 text-xs text-slate-500">前の日の予定から</span>}{(task.status === "done" || task.status === "on_hold") &&
                  <span className="ml-2 text-xs text-slate-500">{task.status === "done" ? "終わった" : "困っている"}</span>}</span>
              </label>
              {todayPlannedIds.has(task.id) && <GoalField key={`${resourceId}:${task.id}:${date}:${undoRevision}`}
                taskId={task.id} taskName={task.name} date={date} resourceId={resourceId} label="きょうの目標（任意）"
                placeholder="きょうはどこまでやりますか（例：単体テストまで）" onBeforeSave={beforeInput} />}
            </li>)}
          </ul>
          {todayPlan.candidates.length > collapsedToday.length && <button type="button" className={cn(textButton, "mb-3 text-sm")} aria-expanded={showAllToday}
            onClick={() => setShowAllToday(value => !value)}>{showAllToday ? "畳む" : `ほか ${todayPlan.candidates.length - collapsedToday.length} 件を表示`}</button>}
        </section>
      <button type="button" className={primaryButton} onClick={() => {
        const latest = useStore.getState();
        const wasFixed = latest.dailyScrumRecords[date]?.resourcePlans[resourceId]?.planTaskIds !== undefined;
        ensureTodayPlanFixed(latest, resourceId, date, todayPlan.planned.map(task => task.id));
        if (!wasFixed) setNotice("きょうの予定を決めました。");
        changeScene("work");
      }}>この予定で始める</button>
    </div>}
    {scene === "work" && <div className="max-w-3xl space-y-6">
      {date === today && <p className="text-sm text-slate-600">
        きょうの予定：{todayPlan.fixed ? todayPlan.planned.length > 0 ? `${todayPlan.planned.length} 件` : "なし" : "まだ決めていません"}
        <button type="button" className={cn(textButton, "ml-3")} onClick={() => changeScene("morning")}>{todayPlan.fixed ? "直す" : "決める"}</button>
      </p>}
      {inputStatus && <p role="status" className="text-sm text-slate-600">{inputStatus}</p>}
        <section ref={currentSectionRef} className="border-t border-slate-200 pt-5">
          <h2 className="text-sm text-slate-500">いまやること</h2>
          {current?.status === "todo" && waitingTaskIds.includes(current.id) && <p className="mt-3 text-sm text-slate-500">前の作業が終わるのを待っています</p>}
          {current ? editor(current) : <p className="py-6 text-slate-600">いま進める作業はありません。</p>}
        </section>
        {next.length > 0 && <section className="border-t border-slate-200 pt-5">
          <h2 className="mb-3 font-medium">このあと</h2>
          <ul className="space-y-4">
            {visibleNext.map(task => <li key={task.id} className="min-w-0">
              <button type="button" className={`${textButton} text-left text-sm break-words`} aria-expanded={expanded === task.id}
                onClick={() => setExpanded(expanded === task.id ? null : task.id)}>{task.name}</button>
              {hasTodayInput(task.id, resourceId, date, dailyLogs) && <span className="ml-2 text-xs text-slate-500">入力済み</span>}
              {task.status === "todo" && waitingTaskIds.includes(task.id) && <span className="ml-2 text-xs text-slate-500">前の作業待ち</span>}
              {task.isCritical && <p className="text-xs text-slate-500">遅れると全体が遅れる作業</p>}
              {expanded === task.id && editor(task)}
            </li>)}
          </ul>
          {next.length > 5 && <button type="button" className={cn(textButton, "mt-4 text-sm")} aria-expanded={showAllNext}
            onClick={() => {
              if (showAllNext && next.slice(5).some(task => task.id === expanded)) setExpanded(null);
              setShowAllNext(value => !value);
            }}>{showAllNext ? "畳む" : `ほか ${next.length - 5} 件を表示`}</button>}
        </section>}
        <section className="border-t border-slate-200 pt-5">
          <h2 className="mb-3 font-medium">困っている</h2>
          {blocked.length ? <ul className="space-y-4">{blocked.map(task => <li key={task.id}>
            <button type="button" className={`${textButton} text-left break-words`} aria-expanded={expanded === task.id}
              onClick={() => setExpanded(expanded === task.id ? null : task.id)}>{task.name}</button>
            {hasTodayInput(task.id, resourceId, date, dailyLogs) && <span className="ml-2 text-xs text-slate-500">入力済み</span>}
            <p className="text-sm text-slate-500 break-words">{task.onHoldReason || "理由は未入力"}</p>
            {expanded === task.id ? editor(task) : <button type="button" className={cn(textButton, "mt-2 text-sm", primaryTaskId === task.id && primaryButton)}
              onClick={() => { beforeInput(); changeTodayTaskStatus(useStore.getState(), task.id, date, "in_progress"); }}>再開する</button>}
          </li>)}</ul> : <p className="text-sm text-slate-500">いまのところありません。</p>}
        </section>
          {todayPlan.unplanned.length > 0 && <section className="border-t border-slate-200 pt-5">
            <h3 className="mb-3 text-sm font-medium">予定になかった作業</h3>
            <p className="mb-3 text-xs text-slate-500">予定に入れずに時間や状態を入れた作業です。</p>
            <ul className="space-y-3 text-sm">{todayPlan.unplanned.map(task => <li key={task.id}>{task.name}</li>)}</ul>
          </section>}
        {completed.length > 0 && <section className="border-t border-slate-200 pt-5">
          <h2 className="mb-3 font-medium">この日に終えた作業</h2>
          <ul className="space-y-4">{completed.map(task => <li key={task.id} className="min-w-0">
            <button type="button" className={cn(textButton, "text-left break-words")} aria-expanded={expanded === task.id}
              onClick={() => setExpanded(expanded === task.id ? null : task.id)}>{task.name}</button>
            {hasTodayInput(task.id, resourceId, date, dailyLogs) && <span className="ml-2 text-xs text-slate-500">入力済み</span>}
            {expanded === task.id && editor(task)}
          </li>)}</ul>
        </section>}
        <section className="space-y-3 border-t border-slate-200 pt-5">
          <NonTaskHoursField key={`${resourceId}:${date}:${undoRevision}`} resourceId={resourceId} date={date} />
          {noWork && <p className="text-sm text-slate-700">この日は作業なしと記録されています。
            <button type="button" className={cn(textButton, "ml-3")} onClick={() => store.setNoWorkDay(resourceId, date, false)}>取り消す</button>
          </p>}
          {summary && <p className={cn("text-sm text-slate-700", summary.atRisk && "text-amber-600", summary.exceeded && "text-red-600")}>
            {formatTodayWorkHours(summary)}
          </p>}
        </section>
    </div>}
    {scene === "closing" && <>
      {inputStatus && <p role="status" className="text-sm text-slate-600">{inputStatus}</p>}
    <div className="grid min-w-0 grid-cols-1 gap-8 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <div className="min-w-0 space-y-6">
        {date === today && plan.candidates.length > 0 && <section className="border-t border-slate-200 pt-5">
          <h2 className="mb-3 font-medium">あしたやること</h2>
          <p className="text-xs text-slate-500">{planDay.getMonth() + 1}/{planDay.getDate()}（{["日", "月", "火", "水", "木", "金", "土"][planDay.getDay()]}）の予定です。日報の「あしたの予定」と、その日の朝会のボードに出ます。どこまでやるかを書くと、あしたの朝の画面と日報に出ます。書かなくても構いません。</p>
          <ul className="my-3 space-y-4">
            {visibleTomorrow.map(task => <li key={task.id} className="min-w-0">
              <label className="flex items-start gap-2 text-sm break-words">
                <input type="checkbox" className="mt-1" checked={plannedIds.has(task.id)} onChange={event => {
                  const selected = new Set(plannedIds);
                  if (event.target.checked) selected.add(task.id);
                  else selected.delete(task.id);
                  const ids = tomorrowPlanIds(plan.candidates, selected, plan.candidates.filter(task => plan.carryIds.includes(task.id)));
                  setTomorrowPlan(useStore.getState(), resourceId, plan.date, ids, plan.tasks.map(task => task.id));
                  setNotice("あしたの予定を記録しました。");
                }} />
                <span>{task.name}{plan.carryIds.includes(task.id) &&
                  <span className="ml-2 text-xs text-slate-500">きょうの予定から</span>}</span>
              </label>
              {plannedIds.has(task.id) && <GoalField key={`${resourceId}:${task.id}:${plan.date}:${undoRevision}`}
                taskId={task.id} taskName={task.name} date={plan.date} resourceId={resourceId} label="あしたの目標（任意）"
                placeholder="あしたはどこまでやりますか（例：単体テストまで）" onBeforeSave={() => {
                  const latest = useStore.getState();
                  if (latest.dailyScrumRecords[plan.date]?.resourcePlans[resourceId]?.planTaskIds !== undefined) return;
                  const ids = plan.tasks.map(task => task.id);
                  setTomorrowPlan(latest, resourceId, plan.date, ids, ids);
                }} />}
            </li>)}
          </ul>
          {plan.candidates.length > collapsedTomorrow.length && <button type="button" className={cn(textButton, "mb-3 text-sm")} aria-expanded={showAllTomorrow}
            onClick={() => setShowAllTomorrow(value => !value)}>{showAllTomorrow ? "畳む" : `ほか ${plan.candidates.length - collapsedTomorrow.length} 件を表示`}</button>}
          <p className="text-xs text-slate-500">すべて外すと、自動の選び方（進行中と始められる順の3件に、きょう手をつけなかった予定の作業を加えたもの）に戻ります。</p>
        </section>}
        <section className="border-t border-slate-200 pt-5">
          <h2 className="mb-3 font-medium">この日に書いたひとこと</h2>
          {comments.length ? <ul className="space-y-3 text-sm">{comments.map(comment => <li className="whitespace-pre-wrap break-words" key={comment.id}>{comment.taskName}：{comment.text}</li>)}</ul>
            : <p className="text-sm text-slate-500">まだありません。</p>}
        </section>
      </div>
      <section className="min-w-0 border-t border-slate-200 pt-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-bold">その日の日報</h2>
          <button type="button" className={cn(textButton, "text-sm")} onClick={async () => {
            try {
              await navigator.clipboard.writeText(report);
              setCopyMessage("日報をコピーしました。");
            } catch {
              reportRef.current?.focus(); reportRef.current?.select();
              setCopyMessage("コピーできませんでした。選択した文をコピーしてください。");
            }
          }}>日報をコピー</button>
        </div>
        <textarea ref={reportRef} aria-label="その日の日報" readOnly value={report} rows={22}
          className="w-full min-w-0 resize-y bg-transparent text-sm leading-7 text-slate-700 outline-none" />
        {copyMessage && <p role="status" className="text-sm text-blue-700">{copyMessage}</p>}
      </section>
    </div>
    </>}
  </div>;
}

function TodayProjectView() {
  const { resources, currentUserId, currentProjectId, setActiveView, storageNeedsReconnect, switchStorageProvider } = useStore();
  const resourceId = resolveTodayResourceId(resources, currentUserId, currentProjectId);
  const [choosingPerson, setChoosingPerson] = useState(false);
  const [isSelecting, setIsSelecting] = useState(false);
  const selecting = useRef(false);
  const choosePerson = async (id: string) => {
    if (selecting.current) return;
    selecting.current = true;
    setIsSelecting(true);
    try {
      const selected = await selectTodayResource(id);
      if (selected && useStore.getState().currentProjectId === currentProjectId) {
        setChoosingPerson(false);
        // 利用者設定の読込みで別の画面が選ばれても、この入力画面に留まる。
        useStore.getState().setActiveView("today");
      }
    } finally {
      selecting.current = false;
      setIsSelecting(false);
    }
  };
  return <div className="h-full min-w-0 overflow-y-auto p-4 text-slate-800 sm:p-8">
    {storageNeedsReconnect ? <section className="max-w-xl space-y-4">
      {/* 未接続の間はプロジェクトが開かれず、担当者を選んでも保存できない。 */}
      <h1 className="text-xl font-bold">保存先のフォルダが接続されていません</h1>
      <p className="text-sm text-slate-600">このままでは担当者を選べず、入力した内容も保存されません。フォルダを接続し直してください。</p>
      <button type="button" className={primaryButton} onClick={() => { void switchStorageProvider("file"); }}>フォルダへ再接続</button>
      <p className="text-sm text-slate-500">フォルダを使わない場合は、右上の「ワークスペース」で保存先を「ブラウザ内部保存」に切り替えてください。</p>
    </section> : !resourceId || choosingPerson ? <section className="max-w-xl space-y-4">
      <h1 className="text-xl font-bold">あなたはどなたですか</h1>
      {resources.length ? <label className="block">このプロジェクトの担当者
        <select className={inputClass} value="" disabled={isSelecting} onChange={event => { void choosePerson(event.target.value); }}>
          <option value="" disabled>選んでください</option>
          {resources.map(resource => <option key={resource.id} value={resource.id}>{resource.name}</option>)}
        </select>
        {isSelecting && <span role="status" className="block text-sm text-slate-500">準備しています…</span>}
      </label> : <>
        <p className="text-sm text-slate-500">まだ担当者が登録されていません。作業の一覧で、担当の欄に名前を入れてください。</p>
        <button type="button" className={textButton} onClick={() => setActiveView("wbs")}>作業の一覧へ</button>
      </>}
    </section> : <TodayWorkspace key={resourceId} resourceId={resourceId} onSwitchPerson={() => setChoosingPerson(true)} />}
  </div>;
}

export default function TodayView() {
  const currentProjectId = useStore(state => state.currentProjectId);
  return <TodayProjectView key={currentProjectId} />;
}

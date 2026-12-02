"use client";
import { sumWorkHours } from "@/lib/workHoursMath";

import { useEffect, useRef, useState } from "react";
import { useStore, type Task } from "@/lib/store";
import { cn } from "@/lib/utils";
import { TaskLabel } from "@/components/TaskLabel";
import { getTaskPathName } from "@/lib/taskPath";
import { resolveTodayResourceId, selectTodayResource } from "@/lib/todayResource";
import { deriveQuantityRemaining, quantityDoneForDate, quantityPace, quantityProgressUpdates } from "@/lib/quantityProgress";
import { resolveDurationDraft } from "@/lib/durationInput";
import { buildDailyReport, commentsForDate } from "@/lib/dailyReport";
import { ensureTodayPlanFixed, setTodayPlan, changeTodayTaskStatus, setTomorrowPlan, updateTodayDailyLog } from "@/lib/todayActions";
import { formatWorkAmount, REMAINING_INCREASE_REASONS, remainingIncreaseOn } from "@/lib/meetingAgenda";
import { missingResultDates } from "@/lib/missingResults";
import { monthlyWorkSummary, formatTodayWorkHours } from "@/lib/workHours";
import { taskGoal, initialTodayScene, type TodayScene, hasNewerStatusLog, selectTodayPlan, selectTomorrowPlan, tomorrowPlanIds, nextPlannedInputTask, initialOpenTaskId, missingInputTasks, hasTodayInput, todayInputStatus, ownLeafTasks, parseLocalDate, progressMessage, remainingForDate, selectCompletedTodayTasks, selectTodayTasks, toLocalDateStr } from "@/lib/todayTasks";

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

function TaskEditor({ task, date, resourceId, waiting, primary, onNotice, onNext, plannedTask, onBeforeInput, pastDate, goal }: {
  task: Task; date: string; resourceId: string; waiting: boolean; primary: boolean;
  onNotice: (text: string) => void; onNext?: () => void; plannedTask: boolean;
  onBeforeInput?: () => void; pastDate: boolean; goal?: string;
}) {
  const store = useStore();
  const { dailyLogs, taskStatusLogs, workingHoursPerDay } = store;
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
  const hours = logs.length ? sumWorkHours(logs) : undefined;
  const inputNextPrimary = Boolean(onNext) && hours !== undefined && !quantityFinished;
  const reportProgress = () => {
    const latest = useStore.getState();
    const updatedTask = latest.tasks.find(item => item.id === task.id);
    if (!updatedTask) return;
    const actual = updatedTask.quantityTotal !== undefined ? updatedTask.actualDuration ?? 0
      : sumWorkHours(latest.dailyLogs.filter(log => log.taskId === task.id && log.date <= date));
    const remaining = remainingForDate(updatedTask, date, latest.dailyLogs, latest.taskStatusLogs);
    const pace = quantityPace(latest.taskStatusLogs.filter(log => log.taskId === task.id && log.date <= date));
    const message = updatedTask.quantityTotal !== undefined && updatedTask.status !== "done" && (updatedTask.quantityDone ?? 0) >= updatedTask.quantityTotal
      ? "全部終わりました。『終わった』を押してください。"
      : updatedTask.quantityTotal !== undefined && pace !== null && pace > 0
      ? `1日あたり ${Number(pace.toFixed(2))} ${updatedTask.quantityUnit || "件"}のペースです。あと約 ${Math.ceil(Math.max(0, updatedTask.quantityTotal - (updatedTask.quantityDone ?? 0)) / pace)} 日で終わる見込みです。`
      : progressMessage(updatedTask.duration, actual, remaining, latest.workingHoursPerDay);
    setProgressNotice(message);
    onNotice(message);
  };
  const [showReason, setShowReason] = useState(false);
  // 書きかけが無いあいだは、共有ストアの理由をそのまま出す（ほかの人の記録も欄に反映される）。
  const [reasonDraft, setReasonDraft] = useState<string | null>(null);
  const reason = reasonDraft ?? task.onHoldReason ?? "";
  const [comment, setComment] = useState("");
  const [reasonError, setReasonError] = useState("");
  const reasonEdited = useRef(false);
  const commentDraft = useRef("");
  const reasonGuard = useEditingGuard("task", task.id, "onHoldReason");
  const reasonInputRef = useRef<HTMLInputElement>(null);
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
    setReasonDraft(null); setShowReason(false); setReasonError("");
    // 欄は開いたまま残るので、フォーカスを外す。次に書き換えるとき onFocus で編集ガードが入り直す。
    reasonInputRef.current?.blur();
    onNotice("困っていることを記録しました。上部の「元に戻す」または入力欄の外で Ctrl+Z で戻せます。");
  };
  const saveComment = () => {
    const text = commentDraft.current.trim();
    if (text) { onBeforeInput?.(); store.addTaskComment(task.id, text); setCommentSaved(true); }
    commentDraft.current = ""; setComment(""); commentGuard.end();
  };
  return <div className="min-w-0 space-y-6 py-4">
    <div>
      <h3 className="break-words text-base font-bold text-slate-800"><TaskLabel task={task} />
        {hours !== undefined && <span className="ml-2 text-xs font-normal text-slate-500">入力済み</span>}
      </h3>
      {goal && <p className="break-words text-sm text-slate-600">きょうの目標：{goal}</p>}
      {isDone && <p className="mt-3">この作業は終わりました。</p>}
      {task.isCritical && <p className="mt-1 text-xs text-slate-500">遅れると全体が遅れる作業</p>}
      {waiting && task.status === "todo" && <p className="mt-1 text-sm text-slate-500">前の作業待ち</p>}
    </div>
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
    {task.quantityTotal === undefined && <div className="border-t border-slate-200 pt-5">
      <DurationField autoFocus={isDone} label={pastDate ? "この日にかけた時間" : "きょうかけた時間"} value={hours} taskId={task.id} field="actualDuration"
        logIds={logs.map(log => log.id).join(",")} hoursPerDay={workingHoursPerDay}
        onCommit={value => {
          onBeforeInput?.();
          updateTodayDailyLog(useStore.getState, task.id, date, value, logs[0]?.startTime, resourceId);
          reportProgress();
        }} />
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
    {task.quantityTotal !== undefined && <div className="border-t border-slate-200 pt-5">
      <DurationField autoFocus={isDone} label={pastDate ? "この日にかけた時間" : "きょうかけた時間"} value={hours} taskId={task.id} field="actualDuration"
        logIds={logs.map(log => log.id).join(",")} hoursPerDay={workingHoursPerDay}
        onCommit={value => {
          onBeforeInput?.();
          updateTodayDailyLog(useStore.getState, task.id, date, value, logs[0]?.startTime, resourceId);
          reportProgress();
        }} />
    </div>}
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
        onNotice(`「${getTaskPathName(task, useStore.getState().tasks)}」が終わりました。上部の「元に戻す」または入力欄の外で Ctrl+Z で戻せます。`);
      }}>終わった</button>
      {task.status !== "on_hold" && <button type="button" className={textButton} aria-expanded={showReason}
        onClick={() => setShowReason(value => !value)}>困っている</button>}
    </div>}
    {/* 困っている間は欄を開いたままにする。記録の直後に閉じると、書けたかどうかが分からない。 */}
    {!isDone && (showReason || task.status === "on_hold") && <div className="space-y-3 border-t border-slate-200 pt-5">
      <label className="block">{task.status === "on_hold" ? "困っていること" : "どんなことで困っていますか"}
        <input ref={reasonInputRef} className={inputClass} value={reason} onFocus={reasonGuard.begin}
          onChange={event => { reasonEdited.current = true; setReasonDraft(event.target.value); }}
          onBlur={() => { if (reasonEdited.current) hold(reason); reasonGuard.end(); }}
          onKeyDown={event => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === "Enter") { event.preventDefault(); hold(reason); }
            if (event.key === "Escape") {
              event.preventDefault(); reasonEdited.current = false; setReasonDraft(null);
              reasonGuard.end(); setReasonError(""); setShowReason(false);
              // 困っている間は欄が残る。フォーカスを外し、次の編集で編集ガードが入り直すようにする。
              event.currentTarget.blur();
            }
          }} />
      </label>
      <div className="flex flex-wrap gap-3 text-sm">
        {["返事を待っている", "やり方が分からない", "別の作業が入った"].map(text => <button type="button" key={text} className={textButton}
          onMouseDown={event => event.preventDefault()} onClick={() => hold(text)}>{text}</button>)}
      </div>
      {reasonError && <p role="alert" className="text-sm text-red-600">{reasonError}</p>}
      {task.status === "on_hold" && reason.trim() === (task.onHoldReason ?? "").trim()
        ? <p role="status" className="text-xs text-slate-500">{task.onHoldReason ? "記録してあります。直すときは書き換えて、Enter または欄の外を押してください。" : "理由はまだ書かれていません。"}</p>
        : <button type="button" className={textButton} onMouseDown={event => event.preventDefault()} onClick={() => hold(reason)}>{task.status === "on_hold" ? "直した理由を記録する" : "理由を記録する"}</button>}
    </div>}
    <div className="border-t border-slate-200 pt-5">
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
    </div>
    {plannedTask && <div className="border-t border-slate-200 pt-5">
      {onNext ? <button type="button" className={cn(textButton, inputNextPrimary && primaryButton)} onClick={onNext}>次の作業へ</button>
        : <p className="text-sm text-slate-500">予定の作業は、ここまでです。</p>}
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
  const todayPlan = selectTodayPlan(tasks, resourceId, date, dailyScrumRecords, dailyLogs, taskStatusLogs);
  const { active, blocked: allBlocked, waitingTaskIds } = selectTodayTasks(tasks, resourceId);
  const pastWithoutPlan = date < today && !todayPlan.fixed;
  const resultPlanned = pastWithoutPlan ? active : todayPlan.planned;
  const resultPlannedIds = new Set(resultPlanned.map(task => task.id));
  const other = pastWithoutPlan ? [] : active.filter(task => !resultPlannedIds.has(task.id));
  const blocked = allBlocked.filter(task => !resultPlannedIds.has(task.id));
  const [openTaskId, setOpenTaskId] = useState<string | null>(() => initialOpenTaskId(resultPlanned, other, resourceId, date, dailyLogs));
  // 対象外になった場合だけ選び直し、状態変更や Undo では保持する。
  if (openTaskId !== null && !ownLeafTasks(tasks, resourceId).some(task => task.id === openTaskId)) {
    setOpenTaskId(initialOpenTaskId(resultPlanned, other, resourceId, date, dailyLogs));
  }
  const openRowRef = useRef<HTMLLIElement>(null);
  const scrollAfterPin = useRef(false);
  useEffect(() => {
    if (scrollAfterPin.current) {
      scrollAfterPin.current = false;
      openRowRef.current?.scrollIntoView({ block: "start" });
    }
  }, [openTaskId]);
  // 「予定にない、ほかの担当作業」から開いた作業は、困っている・終わったに変えても閉じるまでその位置に残す。
  // 状態を変えた途端に別の一覧へ移ると、書いた内容を見失う。
  const otherIndexOf = (id: string | null) => {
    const index = id === null ? -1 : other.findIndex(task => task.id === id);
    return index < 0 ? null : index;
  };
  const [openOtherIndex, setOpenOtherIndex] = useState<number | null>(() => otherIndexOf(openTaskId));
  const openTask = (id: string | null) => {
    scrollAfterPin.current = id !== null;
    setOpenTaskId(id); setOpenOtherIndex(otherIndexOf(id));
  };
  const openOwnTask = openTaskId === null ? undefined : ownLeafTasks(tasks, resourceId).find(task => task.id === openTaskId);
  const displaced = openOtherIndex !== null && openOwnTask && !resultPlannedIds.has(openOwnTask.id)
    && !other.some(task => task.id === openOwnTask.id) ? openOwnTask : null;
  const otherRows = displaced && openOtherIndex !== null
    ? [...other.slice(0, openOtherIndex), displaced, ...other.slice(openOtherIndex)] : other;
  const [selectedScene, setScene] = useState<TodayScene>(() => initialTodayScene({
    date, today, planFixed: todayPlan.fixed, hasCandidates: todayPlan.candidates.length > 0,
  }));
  // 開いたまま日付をまたぐと「① 予定を決める」は過去の日を指す。予定は当日しか直せないので「② 実績を入れる」として扱う。
  const scene: TodayScene = selectedScene === "plan" && date !== today ? "results" : selectedScene;
  const workspaceRef = useRef<HTMLDivElement>(null);
  const changeScene = (value: TodayScene) => {
    setScene(value);
    workspaceRef.current?.scrollIntoView({ block: "start" });
  };
  const todayPlannedIds = new Set(todayPlan.planned.map(task => task.id));
  const collapsedToday = todayPlan.candidates.filter((task, index) => index < 5 || todayPlannedIds.has(task.id));
  const visibleToday = showAllToday ? todayPlan.candidates : collapsedToday;
  const beforeInput = () => {
    if (date === today) ensureTodayPlanFixed(useStore.getState(), resourceId, date, todayPlan.planned.map(task => task.id));
  };
  const nextInputTask = nextPlannedInputTask(resultPlanned, openTaskId ?? "", resourceId, date, dailyLogs);
  const inputStatus = todayInputStatus(tasks, resourceId, date, dailyLogs, taskStatusLogs);
  const completed = selectCompletedTodayTasks(tasks, resourceId, date, dailyLogs, taskStatusLogs).filter(task => !resultPlannedIds.has(task.id) && task.id !== displaced?.id);
  const blockedRows = blocked.filter(task => task.id !== displaced?.id);
  const plan = selectTomorrowPlan(tasks, resourceId, date, dailyScrumRecords, dailyLogs, taskStatusLogs);
  const plannedIds = new Set(plan.tasks.map(task => task.id));
  const collapsedTomorrow = plan.candidates.filter((task, index) => index < 5 || plannedIds.has(task.id));
  const visibleTomorrow = showAllTomorrow ? plan.candidates : collapsedTomorrow;
  const planDay = parseLocalDate(plan.date);
  const visibleOther = showAllNext || otherRows.slice(5).some(task => task.id === openTaskId) ? otherRows : otherRows.slice(0, 5);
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
    const active = selectTodayTasks(latest.tasks, resourceId).active;
    const planned = value < currentToday && !selectedPlan.fixed ? active : selectedPlan.planned;
    const ids = new Set(planned.map(task => task.id));
    const others = active.filter(task => !ids.has(task.id));
    const nextOpenId = initialOpenTaskId(planned, others, resourceId, value, latest.dailyLogs);
    const nextOtherIndex = others.findIndex(task => task.id === nextOpenId);
    setOpenTaskId(nextOpenId); setOpenOtherIndex(nextOtherIndex < 0 ? null : nextOtherIndex);
    setDate(value); setShowAllNext(false); setShowAllTomorrow(false); setShowAllToday(false); setShowAllMissing(false); setNotice(""); setCopyMessage("");
  };
  const moveDate = (direction: number) => {
    const nextDate = parseLocalDate(date);
    nextDate.setDate(nextDate.getDate() + direction);
    goToDate(toLocalDateStr(nextDate));
  };
  const editor = (task: Task) => <TaskEditor key={`${task.id}:${date}:${undoRevision}`} task={task} date={date} resourceId={resourceId}
    goal={taskGoal(dailyScrumRecords, date, resourceId, task.id)} pastDate={date < today} onBeforeInput={beforeInput}
    plannedTask={resultPlannedIds.has(task.id)}
    onNext={resultPlannedIds.has(task.id) && nextInputTask ? () => openTask(nextInputTask.id) : undefined}
    waiting={waitingTaskIds.includes(task.id)} primary onNotice={setNotice} />;
  const taskRows = (rows: Task[], planned = false) => <ul className="space-y-4">{rows.map(task => <li key={task.id}
    ref={openTaskId === task.id ? openRowRef : undefined}
    className={cn("min-w-0", openTaskId === task.id && "rounded-md bg-slate-50 px-4")}>
    {/* 開いている行は TaskEditor が作業名と添え書きを出すので、行の見出しは重ねない。 */}
    {openTaskId !== task.id && <>
      <button type="button" className={cn(textButton, "max-w-full text-left text-sm break-words")} aria-expanded={false}
        onClick={() => openTask(task.id)}><TaskLabel task={task} /></button>
      {hasTodayInput(task.id, resourceId, date, dailyLogs) && <span className="ml-2 text-xs text-slate-500">入力済み</span>}
      {planned && (task.status === "done" || task.status === "on_hold") && <span className="ml-2 text-xs text-slate-500">{task.status === "done" ? "終わった" : "困っている"}</span>}
      {task.status === "todo" && waitingTaskIds.includes(task.id) && <span className="ml-2 text-xs text-slate-500">前の作業待ち</span>}
      {task.isCritical && <p className="text-xs text-slate-500">遅れると全体が遅れる作業</p>}
      {task.status === "on_hold" && <>
        <p className="text-sm text-slate-500 break-words">{task.onHoldReason || "理由は未入力"}</p>
        <button type="button" className={cn(textButton, "mt-2 text-sm")}
          onClick={() => { beforeInput(); changeTodayTaskStatus(useStore.getState(), task.id, date, "in_progress"); }}>再開する</button>
      </>}
    </>}
    {openTaskId === task.id && editor(task)}
  </li>)}</ul>;
  const heading = (name: string, count?: number) => <h2 className="mb-3 text-lg font-bold text-slate-800">{name}
    {count !== undefined && <span className="ml-2 text-sm font-normal text-slate-500">（{count} 件）</span>}
  </h2>;
  return <div ref={workspaceRef} className="min-w-0 space-y-8">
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
        ["plan", "① 予定を決める"],
        ["results", "② 実績を入れる"],
        ["closing", "③ あしたの予定と日報"],
      ] as const).filter(([value]) => value !== "plan" || date >= today).map(([value, label]) =>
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
    {scene === "plan" && <div className="max-w-3xl space-y-8">
        <section className="border-t border-slate-200 pt-6">
          {heading("きょうやる作業", todayPlan.planned.length)}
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
                <span className="min-w-0"><TaskLabel task={task} />{!todayPlan.fixed && todayPlan.carryIds.includes(task.id) &&
                  <span className="ml-2 text-xs text-slate-500">前の日の予定から</span>}{(task.status === "done" || task.status === "on_hold") &&
                  <span className="ml-2 text-xs text-slate-500">{task.status === "done" ? "終わった" : "困っている"}</span>}</span>
              </label>
              {todayPlannedIds.has(task.id) && <GoalField key={`${resourceId}:${task.id}:${date}:${undoRevision}`}
                taskId={task.id} taskName={getTaskPathName(task, tasks)} date={date} resourceId={resourceId} label="きょうの目標（任意）"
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
        changeScene("results");
      }}>この予定で始める</button>
    </div>}
    {scene === "results" && <div className="max-w-3xl space-y-8">
      {date === today && <p className="text-sm text-slate-600">
        きょうの予定：{todayPlan.fixed ? todayPlan.planned.length > 0 ? `${todayPlan.planned.length} 件` : "なし" : "まだ決めていません"}
        <button type="button" className={cn(textButton, "ml-3")} onClick={() => changeScene("plan")}>{todayPlan.fixed ? "直す" : "決める"}</button>
      </p>}
      {inputStatus && <p role="status" className="text-sm text-slate-600">{inputStatus}</p>}
      <section className="border-t border-slate-200 pt-6">
        {heading(pastWithoutPlan ? "担当している作業" : "きょうの予定の作業", resultPlanned.length)}
        {taskRows(resultPlanned, true)}
      </section>
      {otherRows.length > 0 && <section className="border-t border-slate-200 pt-6">
        {heading("予定にない、ほかの担当作業", otherRows.length)}
        {taskRows(visibleOther)}
        {otherRows.length > 5 && <button type="button" className={cn(textButton, "mt-4 text-sm")} aria-expanded={visibleOther.length === otherRows.length}
          onClick={() => {
            if (visibleOther.length === otherRows.length) {
              if (otherRows.slice(5).some(task => task.id === openTaskId)) openTask(null);
              setShowAllNext(false);
            } else setShowAllNext(true);
          }}>{visibleOther.length === otherRows.length ? "畳む" : `ほか ${otherRows.length - 5} 件を表示`}</button>}
      </section>}
      {blockedRows.length > 0 && <section className="border-t border-slate-200 pt-6">
        {heading("困っている作業", blockedRows.length)}
        {taskRows(blockedRows)}
      </section>}
      {completed.length > 0 && <section className="border-t border-slate-200 pt-6">
        {heading("この日に終えた作業", completed.length)}
        {taskRows(completed)}
      </section>}
      <section className="space-y-3 border-t border-slate-200 pt-6">
        {heading("作業以外の時間")}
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
      {inputStatus && <p role="status" className="text-sm text-slate-600">{inputStatus}
        {missingInputTasks(tasks, resourceId, date, dailyLogs, taskStatusLogs).length > 0 && <button type="button" className={cn(textButton, "ml-3")} onClick={() => changeScene("results")}>実績を入れる</button>}
      </p>}
    <div className="grid min-w-0 grid-cols-1 gap-8 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <div className="min-w-0 space-y-8">
        {date === today && plan.candidates.length > 0 && <section className="border-t border-slate-200 pt-6">
          {heading("あしたやる作業", plan.tasks.length)}
          <p className="text-xs text-slate-500">{planDay.getMonth() + 1}/{planDay.getDate()}（{["日", "月", "火", "水", "木", "金", "土"][planDay.getDay()]}）の予定です。日報の「あしたの予定」と、その日の朝会のボードに出ます。どこまでやるかを書くと、「① 予定を決める」の画面と日報に出ます。書かなくても構いません。</p>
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
                <span className="min-w-0"><TaskLabel task={task} />{plan.carryIds.includes(task.id) &&
                  <span className="ml-2 text-xs text-slate-500">きょうの予定から</span>}</span>
              </label>
              {plannedIds.has(task.id) && <GoalField key={`${resourceId}:${task.id}:${plan.date}:${undoRevision}`}
                taskId={task.id} taskName={getTaskPathName(task, tasks)} date={plan.date} resourceId={resourceId} label="あしたの目標（任意）"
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
        <section className="border-t border-slate-200 pt-6">
          {heading("この日に書いたひとこと")}
          {comments.length ? <ul className="space-y-3 text-sm">{comments.map(comment => <li className="whitespace-pre-wrap break-words" key={comment.id}>{getTaskPathName({ id: comment.taskId, name: comment.taskName, parentId: tasks.find(task => task.id === comment.taskId)?.parentId }, tasks)}：{comment.text}</li>)}</ul>
            : <p className="text-sm text-slate-500">まだありません。</p>}
        </section>
      </div>
      <section className="min-w-0 border-t border-slate-200 pt-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          {heading("その日の日報")}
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

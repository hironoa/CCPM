"use client";
import { useStore } from "@/lib/store";
import React, { useState, useMemo, useEffect, useRef } from "react";
import {
  Calendar,
  Save,
  CheckCircle2,
  Clock,
  Target,
  Plus,
  Minus,
  Activity,
  ChevronRight,
} from "lucide-react";

export default function StatusEntryView() {
  const {
    tasks,
    taskStatusLogs,
    updateTaskStatusLog,
    dailyLogs,
    updateDailyLog,
  } = useStore();

  const todayStr = (() => {
    const d = new Date();
    d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
    return d.toISOString().split("T")[0];
  })();

  const [selectedDate, setSelectedDate] = useState(todayStr);
  const [selectedIndex, setSelectedIndex] = useState<number>(0);
  const [editModeIndex, setEditModeIndex] = useState<number | null>(null);

  const leafTasks = useMemo(() => {
    return tasks.filter(
      (t) =>
        !tasks.some((p) => p.parentId === t.id) &&
        t.type !== "project_buffer" &&
        t.type !== "feeding_buffer",
    );
  }, [tasks]);

  const statusData = useMemo(() => {
    return leafTasks.map((t) => {
      const exactLog = taskStatusLogs.find(
        (l) => l.taskId === t.id && l.date === selectedDate,
      );
      const todaysLogs = dailyLogs.filter(
        (l) => l.taskId === t.id && l.date === selectedDate,
      );
      const todaysActual = todaysLogs.reduce((sum, l) => sum + l.hours, 0);

      const pastDailyLogs = dailyLogs.filter(
        (l) => l.taskId === t.id && l.date <= selectedDate,
      );
      const actualDuration = pastDailyLogs.reduce((sum, l) => sum + l.hours, 0);

      const pastLogs = taskStatusLogs
        .filter((l) => l.taskId === t.id && l.date <= selectedDate)
        .sort((a, b) => b.date.localeCompare(a.date));
      const latestLog = pastLogs.length > 0 ? pastLogs[0] : null;

      let defaultRemaining;
      if (latestLog) {
        const intermediateLogs = dailyLogs.filter(
          (l) =>
            l.taskId === t.id &&
            l.date > latestLog.date &&
            l.date <= selectedDate,
        );
        const intermediateHours = intermediateLogs.reduce(
          (sum, l) => sum + l.hours,
          0,
        );
        defaultRemaining = Math.max(
          0,
          latestLog.remainingDuration - intermediateHours,
        );
      } else {
        defaultRemaining = Math.max(0, t.duration - actualDuration);
      }

      const defaultProgress = latestLog ? latestLog.progress : t.progress || 0;

      return {
        task: t,
        todaysActual,
        actualDuration,
        progress: exactLog ? exactLog.progress : defaultProgress,
        remainingDuration: exactLog
          ? exactLog.remainingDuration
          : defaultRemaining,
        isSavedForDate: !!exactLog && todaysLogs.length > 0,
      };
    });
  }, [leafTasks, taskStatusLogs, dailyLogs, selectedDate]);

  const handleUpdate = (
    taskId: string,
    progress: number,
    remainingDuration: number,
    todaysHours: number,
  ) => {
    updateDailyLog(taskId, selectedDate, todaysHours);
    updateTaskStatusLog(taskId, selectedDate, progress, remainingDuration);
  };

  const getProgressColor = (p: number) => {
    if (p === 100) return "bg-emerald-500";
    if (p > 0) return "bg-blue-500";
    return "bg-slate-300";
  };

  return (
    <div className="flex flex-col h-full bg-slate-50/30 overflow-auto w-full p-4 sm:p-6 items-center">
      <div className="w-full max-w-5xl space-y-6">
        {/* Header Section */}
        <div className="flex justify-end shrink-0">
          <div className="flex items-center gap-3 bg-white px-4 py-2 rounded-lg border border-slate-200 shadow-sm">
            <Calendar className="w-5 h-5 text-blue-600" />
            <input
              type="date"
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value)}
              className="bg-transparent border-none text-sm font-semibold text-slate-700 outline-none cursor-pointer"
            />
          </div>
        </div>

        {/* Task List Section */}
        <div className="bg-white border border-slate-200/60 rounded-xl shadow-sm overflow-hidden flex flex-col">
          {statusData.length > 0 ? (
            statusData.map(
              (
                {
                  task,
                  todaysActual,
                  actualDuration,
                  progress,
                  remainingDuration,
                  isSavedForDate,
                },
                index,
              ) => (
                <StatusCard
                  key={task.id}
                  task={task}
                  todaysActual={todaysActual}
                  actualDuration={actualDuration}
                  initialProgress={progress}
                  initialRemaining={remainingDuration}
                  isSavedForDate={isSavedForDate}
                  onSave={(p: number, r: number, h: number) =>
                    handleUpdate(task.id, p, r, h)
                  }
                  progressColor={getProgressColor(progress)}
                  index={index}
                  isActive={selectedIndex === index}
                  isEditing={editModeIndex === index}
                  onSelect={() => setSelectedIndex(index)}
                  onEnterEdit={() => {
                    setSelectedIndex(index);
                    setEditModeIndex(index);
                  }}
                  onExitEdit={() => setEditModeIndex(null)}
                  onMove={(dir: number) => {
                    setSelectedIndex((prev) =>
                      Math.max(0, Math.min(statusData.length - 1, prev + dir)),
                    );
                  }}
                />
              ),
            )
          ) : (
            <div className="py-20 flex flex-col items-center justify-center text-slate-400">
              <CheckCircle2 className="w-12 h-12 text-slate-200 mb-3" />
              <p className="font-semibold">記録可能なタスクがありません</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function StatusCard({
  task,
  todaysActual,
  actualDuration,
  initialProgress,
  initialRemaining,
  isSavedForDate,
  onSave,
  progressColor,
  index,
  isActive,
  isEditing,
  onSelect,
  onEnterEdit,
  onExitEdit,
  onMove,
}: any) {
  const [p, setP] = useState(initialProgress);
  const [r, setR] = useState(initialRemaining);
  const [h, setH] = useState(todaysActual);
  const cardRef = useRef<HTMLDivElement>(null);
  const hInputRef = useRef<HTMLInputElement>(null);

  useMemo(() => {
    setP(initialProgress);
    setR(initialRemaining);
    setH(todaysActual);
  }, [initialProgress, initialRemaining, todaysActual]);

  const actualTotal = actualDuration - todaysActual + h;

  // 自動的に進捗率を計算（実績工数 ÷ (実績工数 ＋ 残工数) × 100）
  useEffect(() => {
    const expected = actualTotal + r;
    if (expected > 0) {
      setP(Math.round((actualTotal / expected) * 100));
    } else {
      setP(0);
    }
  }, [h, r, actualTotal]);

  useEffect(() => {
    if (isActive && !isEditing) {
      cardRef.current?.focus();
    }
  }, [isActive, isEditing]);

  useEffect(() => {
    if (isActive && isEditing) {
      hInputRef.current?.focus();
      hInputRef.current?.select();
    }
  }, [isActive, isEditing]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (!isEditing) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        onMove(1);
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        onMove(-1);
      } else if (e.key === "Enter") {
        e.preventDefault();
        onEnterEdit();
      }
    } else {
      if (e.key === "Enter") {
        e.preventDefault();
        onSave(p, r, h);
        onExitEdit();
        onMove(1);
      } else if (e.key === "Escape") {
        e.preventDefault();
        setP(initialProgress);
        setR(initialRemaining);
        setH(todaysActual);
        onExitEdit();
      }
    }
  };

  const handleComplete = () => {
    setP(100);
    setR(0);
  };

  const hasChanged =
    p !== initialProgress || r !== initialRemaining || h !== todaysActual;
  const isCompleted = p === 100;

  return (
    <div
      ref={cardRef}
      tabIndex={isActive && !isEditing ? 0 : -1}
      onClick={() => onSelect()}
      onKeyDown={handleKeyDown}
      className={`group flex flex-col lg:flex-row items-center gap-6 p-5 border-b border-slate-100 last:border-b-0 hover:bg-slate-50/80 outline-none transition-all duration-300 ${isActive ? (isEditing ? "ring-2 ring-inset ring-amber-500 bg-amber-50/10" : "ring-2 ring-inset ring-blue-500 bg-blue-50/10") : ""} ${isCompleted && !isActive ? "opacity-80 bg-slate-50/50" : "bg-white"}`}
    >
      {/* Left: Task Info */}
      <div className="flex-1 w-full flex flex-col gap-1.5 min-w-[200px]">
        <div className="flex items-center gap-2.5">
          <div
            className={`w-2.5 h-2.5 rounded-full shadow-sm ${p === 100 ? "bg-emerald-500" : "bg-blue-500"}`}
          />
          <h3
            className={`font-bold text-slate-800 text-lg truncate ${isCompleted ? "line-through text-slate-500" : ""}`}
            title={task.name}
          >
            {task.name}
          </h3>
        </div>
        <div className="flex items-center gap-5 text-xs font-semibold text-slate-500 mt-1 px-5">
          <span className="flex items-center gap-1.5">
            <Target className="w-4 h-4 text-slate-400" /> 計画:{" "}
            {task.duration.toFixed(1)}h
          </span>
          <span className="flex items-center gap-1.5">
            <Clock className="w-4 h-4 text-blue-400" /> 累計:{" "}
            {actualTotal.toFixed(1)}h
          </span>
        </div>
      </div>

      {/* Center/Right: Inputs */}
      <div className="flex flex-col sm:flex-row items-center gap-6 w-full lg:w-auto">
        {/* Today's Work Input */}
        <div className="flex flex-col gap-2 w-full sm:w-auto">
          <label className="text-[11px] uppercase font-bold text-slate-400 tracking-wider">
            本日作業 (h)
          </label>
          <div className="flex items-center bg-white border border-slate-200 rounded-xl overflow-hidden h-10 w-32 shadow-sm focus-within:border-blue-400 focus-within:ring-2 focus-within:ring-blue-100 transition-all">
            <button
              onClick={() => setH(Math.max(0, h - 0.5))}
              className="w-10 h-full flex items-center justify-center text-slate-400 hover:text-blue-600 hover:bg-blue-50 transition"
            >
              <Minus className="w-4 h-4" />
            </button>
            <input
              ref={hInputRef}
              type="number"
              step="0.5"
              min="0"
              value={h}
              onChange={(e) => setH(parseFloat(e.target.value) || 0)}
              onFocus={() => {
                if (!isEditing) onEnterEdit();
              }}
              className="flex-1 w-full text-center font-mono text-sm font-bold text-blue-600 bg-transparent outline-none"
            />
            <button
              onClick={() => setH(h + 0.5)}
              className="w-10 h-full flex items-center justify-center text-slate-400 hover:text-blue-600 hover:bg-blue-50 transition"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Remaining Input */}
        <div className="flex flex-col gap-2 w-full sm:w-auto">
          <label className="text-[11px] uppercase font-bold text-slate-400 tracking-wider">
            残予測 (h)
          </label>
          <div className="flex items-center bg-white border border-slate-200 rounded-xl overflow-hidden h-10 w-32 shadow-sm focus-within:border-slate-400 focus-within:ring-2 focus-within:ring-slate-100 transition-all">
            <button
              onClick={() => setR(Math.max(0, r - 0.5))}
              className="w-10 h-full flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition"
            >
              <Minus className="w-4 h-4" />
            </button>
            <input
              type="number"
              step="0.5"
              min="0"
              value={r}
              onChange={(e) => setR(parseFloat(e.target.value) || 0)}
              onFocus={() => {
                if (!isEditing) onEnterEdit();
              }}
              className="flex-1 w-full text-center font-mono text-sm font-bold text-slate-700 bg-transparent outline-none"
            />
            <button
              onClick={() => setR(r + 0.5)}
              className="w-10 h-full flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Progress Slider */}
        <div className="flex flex-col gap-1.5 w-full sm:w-40 pt-1">
          <div className="flex justify-between items-center px-1">
            <label className="text-[11px] uppercase font-bold text-slate-400 tracking-wider">
              自動進捗率
            </label>
            <span
              className={`text-[12px] font-mono font-bold ${p === 100 ? "text-emerald-600" : "text-slate-700"}`}
            >
              {Math.round(p)}%
            </span>
          </div>
          <input
            type="range"
            min="0"
            max="100"
            value={p}
            disabled
            className={`w-full h-2 rounded-lg appearance-none bg-slate-200 transition-colors cursor-not-allowed ${p === 100 ? "accent-emerald-500" : "accent-blue-500"}`}
          />
        </div>

        {/* Divider */}
        <div className="hidden lg:block w-px h-16 bg-slate-200 mx-1"></div>

        {/* Actions */}
        <div className="flex sm:flex-col lg:flex-col gap-2 w-full lg:w-28 mt-4 lg:mt-0">
          {hasChanged || !isSavedForDate ? (
            <button
              onClick={() => onSave(p, r, h)}
              className="flex-1 flex items-center justify-center gap-1.5 h-10 bg-slate-900 text-white rounded-xl shadow-[0_4px_14px_0_rgba(0,0,0,0.1)] hover:bg-slate-800 hover:shadow-[0_6px_20px_rgba(0,0,0,0.15)] transition-all font-bold text-xs"
            >
              <Save className="w-4 h-4" /> 保存
            </button>
          ) : (
            <div className="flex-1 flex items-center justify-center gap-1.5 h-10 bg-emerald-50 text-emerald-600 border border-emerald-200/50 rounded-xl font-bold text-xs">
              <CheckCircle2 className="w-4 h-4" /> 保存済
            </div>
          )}
          {!isCompleted && (
            <button
              onClick={handleComplete}
              className="flex-1 flex items-center justify-center gap-1.5 h-8 bg-white border border-slate-200 text-slate-600 rounded-lg hover:bg-slate-50 hover:text-slate-900 transition-colors text-[11px] font-bold shadow-sm"
            >
              完了マーク
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

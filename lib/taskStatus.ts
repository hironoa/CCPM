import type { TaskStatus } from "./types.ts";

export const TASK_STATUS_LABEL: Record<TaskStatus, string> = {
  todo: "未着手",
  in_progress: "進行中",
  on_hold: "保留/待ち",
  done: "完了",
};

export const TASK_STATUS_BADGE_CLASS: Record<TaskStatus, string> = {
  todo: "bg-slate-100 text-slate-600",
  in_progress: "bg-blue-100 text-blue-700",
  on_hold: "bg-orange-100 text-orange-700",
  done: "bg-green-100 text-green-700",
};

export const TASK_STATUS_TEXT_CLASS: Record<TaskStatus, string> = {
  todo: "text-slate-500",
  in_progress: "text-blue-700",
  on_hold: "text-orange-600",
  done: "text-green-700",
};

export const TASK_STATUS_SURFACE_CLASS: Record<TaskStatus, string> = {
  todo: "bg-slate-100 border-slate-200",
  in_progress: "bg-blue-50 border-blue-200",
  on_hold: "bg-orange-50 border-orange-200",
  done: "bg-green-50 border-green-200",
};

export const TASK_STATUS_DOT_CLASS: Record<TaskStatus, string> = {
  todo: "bg-slate-400",
  in_progress: "bg-blue-500",
  on_hold: "bg-orange-500",
  done: "bg-green-500",
};

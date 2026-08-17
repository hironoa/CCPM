export type NotificationTone = "info" | "success" | "warning" | "error";

export interface AppNotification {
  id: string;
  tone: NotificationTone;
  message: string;
  detail?: string;
  /** null の場合は自動で閉じない */
  durationMs: number | null;
}

export interface NotifyInput {
  tone?: NotificationTone;
  message: string;
  detail?: string;
  /** 明示指定がなければ tone ごとの既定値を使う */
  durationMs?: number | null;
}

const defaultDurationMs: Record<NotificationTone, number | null> = {
  info: 5000,
  success: 4000,
  warning: 8000,
  // 失敗は利用者が読んで閉じるまで残す
  error: null,
};

const maxVisible = 4;

let notifications: AppNotification[] = [];
let sequence = 0;
const listeners = new Set<() => void>();
const timers = new Map<string, ReturnType<typeof setTimeout>>();

const emit = () => {
  listeners.forEach((listener) => listener());
};

const clearTimer = (id: string) => {
  const timer = timers.get(id);
  if (timer === undefined) return;
  clearTimeout(timer);
  timers.delete(id);
};

export const subscribeNotifications = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export const getNotifications = (): AppNotification[] => notifications;

export const notify = (input: NotifyInput): string => {
  const tone = input.tone ?? "info";
  const durationMs =
    input.durationMs === undefined ? defaultDurationMs[tone] : input.durationMs;
  sequence += 1;
  const id = `notification-${sequence}`;

  const next = [
    ...notifications,
    { id, tone, message: input.message, detail: input.detail, durationMs },
  ];
  // 表示上限を超えた分は古いものから捨てる。タイマーも一緒に片付ける。
  notifications = next.slice(-maxVisible);
  next
    .slice(0, Math.max(0, next.length - maxVisible))
    .forEach((dropped) => clearTimer(dropped.id));
  emit();

  if (durationMs !== null) {
    timers.set(
      id,
      setTimeout(() => dismissNotification(id), durationMs),
    );
  }
  return id;
};

export const dismissNotification = (id: string) => {
  clearTimer(id);
  const remaining = notifications.filter(
    (notification) => notification.id !== id,
  );
  if (remaining.length === notifications.length) return;
  notifications = remaining;
  emit();
};

/** テストや画面の切り替えで通知を空にする */
export const clearNotifications = () => {
  notifications.forEach((notification) => clearTimer(notification.id));
  if (notifications.length === 0) return;
  notifications = [];
  emit();
};

const unknownCause = "原因を特定できませんでした。";

export const describeError = (error: unknown): string => {
  if (error instanceof Error) return error.message.trim() || unknownCause;
  const text = String(error).trim();
  return text === "" || text === "[object Object]" ? unknownCause : text;
};

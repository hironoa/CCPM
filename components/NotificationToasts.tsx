'use client';

import { useSyncExternalStore } from 'react';
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';
import {
  dismissNotification,
  getNotifications,
  subscribeNotifications,
  type NotificationTone,
} from '@/lib/notifications';

const toneStyles: Record<
  NotificationTone,
  { container: string; icon: string; Icon: typeof Info }
> = {
  info: {
    container: 'bg-white border-slate-200 text-slate-700',
    icon: 'text-blue-500',
    Icon: Info,
  },
  success: {
    container: 'bg-white border-green-200 text-slate-700',
    icon: 'text-green-600',
    Icon: CheckCircle2,
  },
  warning: {
    container: 'bg-amber-50 border-amber-200 text-amber-900',
    icon: 'text-amber-600',
    Icon: AlertTriangle,
  },
  error: {
    container: 'bg-red-50 border-red-200 text-red-900',
    icon: 'text-red-600',
    Icon: XCircle,
  },
};

export function NotificationToasts() {
  const notifications = useSyncExternalStore(
    subscribeNotifications,
    getNotifications,
    getNotifications,
  );

  if (notifications.length === 0) return null;

  return (
    <div
      className="fixed bottom-6 right-6 z-[300] flex w-[min(24rem,calc(100vw-3rem))] flex-col gap-2"
      role="region"
      aria-label="通知"
    >
      {notifications.map((notification) => {
        const { container, icon, Icon } = toneStyles[notification.tone];
        return (
          <div
            key={notification.id}
            role={notification.tone === 'error' ? 'alert' : 'status'}
            className={`flex items-start gap-3 rounded-lg border px-4 py-3 shadow-lg animate-in fade-in slide-in-from-bottom-2 duration-200 ${container}`}
          >
            <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${icon}`} />
            <div className="min-w-0 flex-1">
              <p className="break-words text-sm font-medium leading-relaxed">
                {notification.message}
              </p>
              {notification.detail && (
                <p className="mt-1 break-words text-xs leading-relaxed opacity-80">
                  {notification.detail}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => dismissNotification(notification.id)}
              aria-label="通知を閉じる"
              className="-mr-1 -mt-1 rounded p-1 opacity-60 transition-opacity hover:opacity-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        );
      })}
    </div>
  );
}

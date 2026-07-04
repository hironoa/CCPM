'use client';

import { useStore } from '@/lib/store';

const labels = {
  idle: '', syncing: '同期中…', synced: '同期済み', delayed: '同期が遅延しています', offline: 'オフライン',
};

export function SyncStatus() {
  const status = useStore((state) => state.syncStatus);
  if (status === 'idle') return null;
  const warning = status === 'delayed' || status === 'offline';
  return (
    <span role="status" className={`text-xs ${warning ? 'font-medium text-amber-700' : 'text-slate-400'}`}>
      {labels[status]}
    </span>
  );
}

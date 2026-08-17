'use client';

import { useStore } from '@/lib/store';
import type { SaveState } from '@/lib/store';

const labels: Record<SaveState, string> = {
  idle: '',
  pending: '未保存の変更',
  saving: '保存中…',
  saved: 'すべての変更を保存しました',
  failed: '保存できていません',
};

export function SaveStatus() {
  const saveState = useStore((state) => state.saveState);
  const label = labels[saveState];
  if (!label) return null;

  const isFailure = saveState === 'failed';
  return (
    <span
      role="status"
      className={`whitespace-nowrap text-xs ${
        isFailure ? 'font-medium text-red-700' : 'text-slate-500'
      }`}
    >
      {label}
    </span>
  );
}

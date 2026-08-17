'use client';

import { AlertTriangle, RotateCcw } from 'lucide-react';
import { useStore } from '@/lib/store';

const formatOccurredAt = (isoString: string) => {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return null;
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
};

export function SaveFailureBanner() {
  const saveFailure = useStore((state) => state.saveFailure);
  const saveState = useStore((state) => state.saveState);
  const retrySave = useStore((state) => state.retrySave);

  if (!saveFailure) return null;

  const occurredAt = formatOccurredAt(saveFailure.occurredAt);
  const isRetrying = saveState === 'pending' || saveState === 'saving';

  return (
    <div
      role="alert"
      className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-red-200 bg-red-50 px-8 py-3"
    >
      <AlertTriangle className="h-5 w-5 shrink-0 text-red-600" />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-red-900">
          変更を保存できていません。このタブを閉じると編集内容が失われます。
        </p>
        <p className="mt-0.5 break-words text-xs text-red-800">
          {saveFailure.message}
          {occurredAt && <span className="ml-2 opacity-75">（{occurredAt} 時点）</span>}
        </p>
      </div>
      <button
        type="button"
        onClick={retrySave}
        disabled={isRetrying}
        className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-red-300 bg-white px-3 py-1.5 text-sm font-medium text-red-800 shadow-sm transition-colors hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-60"
      >
        <RotateCcw className="h-4 w-4" />
        {isRetrying ? '再試行中…' : '再試行'}
      </button>
    </div>
  );
}

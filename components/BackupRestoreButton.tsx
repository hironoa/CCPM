'use client';

import { useRef, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { describeError, notify } from '@/lib/notifications';
import { parseBackup } from '@/lib/projectBackup';
import { useStore } from '@/lib/store';
import { cn } from '@/lib/utils';

const defaultClassName = 'px-3 py-1.5 flex items-center gap-1.5 text-sm font-medium bg-white border border-slate-300 rounded-md hover:bg-slate-50 text-slate-700 transition-colors shadow-sm disabled:cursor-not-allowed disabled:opacity-50';
const disabledClassName = 'disabled:cursor-not-allowed disabled:opacity-50';

export function BackupRestoreButton({ className = defaultClassName }: { className?: string }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [isRestoring, setIsRestoring] = useState(false);

  const restoreBackup = async (
    event: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const input = event.currentTarget;

    try {
      if (isRestoring) return;

      const file = input.files?.[0];
      if (!file) return;

      setIsRestoring(true);
      const result = parseBackup(await file.text());
      if (!result.ok) {
        notify({
          tone: 'error',
          message: 'バックアップを復元できませんでした',
          detail: result.message,
        });
        return;
      }

      const { lastProjectName } = await useStore
        .getState()
        .restoreBackup(result.backup);
      notify({
        tone: 'success',
        message: 'バックアップから復元しました',
        detail: `「${lastProjectName}」を復元しました`,
      });
    } catch (error) {
      notify({
        tone: 'error',
        message: 'バックアップの復元に失敗しました',
        detail: describeError(error),
      });
    } finally {
      setIsRestoring(false);
      input.value = '';
    }
  };

  return (
    <>
      <input
        ref={inputRef}
        type="file"
        accept="application/json,.json"
        className="hidden"
        onChange={restoreBackup}
      />
      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        disabled={isRestoring}
        className={cn(
          className,
          className !== defaultClassName && disabledClassName,
        )}
      >
        <RotateCcw className="w-4 h-4" />
        復元
      </button>
    </>
  );
}

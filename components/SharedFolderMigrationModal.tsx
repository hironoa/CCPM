'use client';

import type { MigrationPlan } from '@/lib/collaboration/migration';
import { migrationSummary } from '@/lib/collaboration/migration';

export function SharedFolderMigrationModal({
  plan,
  migrating,
  error,
  onMigrate,
  onLater,
}: {
  plan: MigrationPlan;
  migrating: boolean;
  error: string | null;
  onMigrate(): void;
  onLater(): void;
}) {
  const summary = migrationSummary(plan);
  return (
    <div className="fixed inset-0 z-[250] flex items-center justify-center bg-slate-900/50 p-4">
      <div className="w-full max-w-lg rounded-xl bg-white p-6 shadow-xl">
        <h2 className="text-lg font-bold text-slate-800">共有フォルダを共同編集形式へ移行</h2>
        <p className="mt-2 text-sm text-slate-600">
          「{summary.projectName}」の既存データをバックアップしてから移行します。
        </p>
        <dl className="mt-4 grid grid-cols-2 gap-3 rounded-lg bg-slate-50 p-4 text-sm">
          <div><dt className="text-slate-500">タスク</dt><dd className="font-semibold">{summary.taskCount}件</dd></div>
          <div><dt className="text-slate-500">担当者</dt><dd className="font-semibold">{summary.resourceCount}件</dd></div>
          <div className="col-span-2"><dt className="text-slate-500">バックアップ先</dt><dd className="break-all font-mono text-xs">{summary.backupPath}</dd></div>
          <div className="col-span-2"><dt className="text-slate-500">未対応の担当者</dt><dd className={summary.unmatchedResourceCount ? 'font-semibold text-amber-700' : 'font-semibold text-emerald-700'}>{summary.unmatchedResourceCount}件</dd></div>
        </dl>
        {error && <p role="alert" className="mt-3 text-sm text-red-600">{error}</p>}
        <div className="mt-6 flex justify-end gap-3">
          <button type="button" onClick={onLater} disabled={migrating} className="rounded-md border border-slate-200 px-4 py-2 text-sm text-slate-600 disabled:opacity-50">後で</button>
          <button type="button" onClick={onMigrate} disabled={migrating} className="rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-50">
            {migrating ? '移行中…' : 'バックアップして移行'}
          </button>
        </div>
      </div>
    </div>
  );
}

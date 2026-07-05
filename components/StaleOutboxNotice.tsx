'use client';

import { useState } from 'react';
import { AlertTriangle, Download, Trash2 } from 'lucide-react';
import { createOutboxAuditJson } from '@/lib/collaboration/outbox';
import { useStore } from '@/lib/store';

export function StaleOutboxNotice() {
  const operations = useStore((state) => state.staleOutboxOperations);
  const projectId = useStore((state) => state.currentProjectId);
  const discard = useStore((state) => state.discardStaleOutbox);
  const [confirming, setConfirming] = useState(false);
  const [discarding, setDiscarding] = useState(false);

  if (!projectId || operations.length === 0) return null;

  const downloadAudit = () => {
    const json = createOutboxAuditJson({ kind: 'project', projectId }, operations);
    const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `ccpm-outbox-${projectId}-${new Date().toISOString().replaceAll(':', '-')}.json`;
    anchor.click();
    URL.revokeObjectURL(url);
  };

  const discardConfirmed = async () => {
    setDiscarding(true);
    try {
      await discard();
      setConfirming(false);
    } finally {
      setDiscarding(false);
    }
  };

  return (
    <div className="flex items-center gap-2 rounded-md border border-amber-200 bg-amber-50 px-2 py-1 text-xs text-amber-800">
      <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
      <span>旧世代の未送信変更 {operations.length}件</span>
      <button type="button" onClick={downloadAudit} className="inline-flex items-center gap-1 font-medium hover:text-amber-950">
        <Download className="h-3.5 w-3.5" />監査JSON
      </button>
      {confirming ? (
        <>
          <span>破棄しますか？</span>
          <button type="button" disabled={discarding} onClick={() => void discardConfirmed()} className="font-semibold text-red-700 disabled:opacity-50">
            {discarding ? '破棄中…' : '破棄する'}
          </button>
          <button type="button" disabled={discarding} onClick={() => setConfirming(false)} className="text-slate-600 disabled:opacity-50">取消</button>
        </>
      ) : (
        <button type="button" onClick={() => setConfirming(true)} className="inline-flex items-center gap-1 font-medium text-red-700">
          <Trash2 className="h-3.5 w-3.5" />破棄
        </button>
      )}
    </div>
  );
}

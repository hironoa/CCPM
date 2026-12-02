'use client';
import { TaskLabel } from "@/components/TaskLabel";

import { useStore } from '@/lib/store';

export default function ConflictCenterView() {
  const tasks = useStore((state) => state.tasks);
  const conflicts = useStore((state) => state.conflicts);
  const resolveConflict = useStore((state) => state.resolveConflict);
  return (
    <div className="h-full overflow-auto p-6">
      <h2 className="text-lg font-bold text-slate-800">競合センター</h2>
      <p className="mt-1 text-sm text-slate-500">同じ項目を同時に変更した候補を選択します。</p>
      {conflicts.length === 0 ? (
        <div className="mt-8 rounded-lg border border-dashed border-slate-200 p-8 text-center text-sm text-slate-400">未解決の競合はありません</div>
      ) : (
        <div className="mt-5 space-y-4">
          {conflicts.map((conflict) => (
            <section key={conflict.conflictId} className="rounded-lg border border-amber-200 bg-amber-50/40 p-4">
              {conflict.entityType === 'task' && tasks.filter(task => task.id === conflict.entityId).map(task => (
                <div key={task.id} className="mb-1 break-words text-sm font-medium text-slate-800"><TaskLabel task={task} /></div>
              ))}
              <div className="font-medium text-slate-800">{conflict.entityType} / {conflict.entityId} / {conflict.field}</div>
              <div className="mt-3 grid gap-2 sm:grid-cols-2">
                {conflict.candidates.map((candidate) => (
                  <button key={candidate.operationId} onClick={() => resolveConflict(conflict.conflictId, candidate.operationId)} className="rounded border border-slate-200 bg-white p-3 text-left text-sm hover:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-500">
                    <div className="break-words text-slate-700">{JSON.stringify(candidate.value)}</div>
                    <div className="mt-1 text-xs text-slate-400">
                      {candidate.actorId || candidate.deviceId || '不明な利用者'}
                      {candidate.createdAt ? ` / ${new Date(candidate.createdAt).toLocaleString()}` : ''}
                    </div>
                    {/* 操作IDは競合した候補を見分けるための識別子なので読める濃さにする。
                        slate-300 は白背景で 1.48:1 しかなく、10px と相まってほぼ見えなかった。 */}
                    <div className="mt-0.5 text-[10px] text-slate-500">{candidate.operationId}</div>
                  </button>
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}

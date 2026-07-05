'use client';

import { useStore } from '@/lib/store';

export function ConflictIndicator({ entityId, field }: { entityId: string; field: string }) {
  const count = useStore((state) => state.conflicts.filter(
    (item) => item.entityId === entityId && item.field === field,
  ).length);
  if (!count) return null;
  return (
    <span
      role="status"
      aria-label={`未解決の競合 ${count}件`}
      className="ml-1 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-amber-100 px-1 text-[10px] font-bold text-amber-700"
    >!</span>
  );
}

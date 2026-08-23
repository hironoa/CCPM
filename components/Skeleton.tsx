import { cn } from '@/lib/utils';

export function SkeletonBar({ className }: { className?: string }): React.JSX.Element {
  return <div aria-hidden="true" className={cn('h-4 animate-pulse rounded bg-slate-200', className)} />;
}

export function ViewSkeleton(): React.JSX.Element {
  return (
    <div className="flex h-full flex-col gap-4 p-6">
      <span className="sr-only">読み込み中</span>
      <div aria-hidden="true" className="flex flex-1 flex-col gap-4">
        <SkeletonBar className="h-6 w-48" />
        <div className="grid grid-cols-3 gap-4">
          {Array.from({ length: 3 }, (_, index) => (
            <div key={index} className="rounded-xl border border-slate-200/60 bg-white p-4">
              <SkeletonBar className="mb-3 h-3 w-20" />
              <SkeletonBar className="h-7 w-16" />
            </div>
          ))}
        </div>
        <div className="flex flex-1 rounded-xl border border-slate-200/60 bg-white p-6">
          <div className="flex w-full flex-col gap-4">
            <SkeletonBar className="h-5 w-40" />
            <SkeletonBar className="h-full w-full" />
          </div>
        </div>
      </div>
    </div>
  );
}

export function AppShellSkeleton(): React.JSX.Element {
  return (
    // 読み上げ用の「読み込み中」は内側の ViewSkeleton が持つ。ここで重ねると2回読まれる。
    <div className="flex h-screen bg-[#f8fafc]">
      <aside aria-hidden="true" className="flex w-64 shrink-0 flex-col gap-4 border-r border-slate-200/70 bg-white px-6 py-6">
        <SkeletonBar className="mb-4 h-8 w-32" />
        {Array.from({ length: 10 }, (_, index) => (
          <SkeletonBar key={index} className="w-full" />
        ))}
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <div aria-hidden="true" className="flex min-h-[64px] items-center border-b border-slate-200/70 px-6">
          <SkeletonBar className="h-5 w-48" />
        </div>
        <div className="min-h-0 flex-1">
          <ViewSkeleton />
        </div>
      </div>
    </div>
  );
}

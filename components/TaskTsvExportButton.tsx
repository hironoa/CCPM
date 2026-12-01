'use client';

import { Table } from 'lucide-react';
import { describeError, notify } from '@/lib/notifications';
import { buildTaskTsv, buildTaskTsvFileName } from '@/lib/taskTsv';
import { useStore } from '@/lib/store';

const defaultClassName = 'px-3 py-1.5 flex items-center gap-1.5 text-sm font-medium bg-white border border-slate-300 rounded-md hover:bg-slate-50 text-slate-700 transition-colors shadow-sm';

export function TaskTsvExportButton({ className = defaultClassName }: { className?: string }) {
  const tasks = useStore((state) => state.tasks);
  const resources = useStore((state) => state.resources);
  const dailyLogs = useStore((state) => state.dailyLogs);
  const taskStatusLogs = useStore((state) => state.taskStatusLogs);
  const currentProjectId = useStore((state) => state.currentProjectId);
  const projects = useStore((state) => state.projects);
  const project = currentProjectId
    ? projects.find((candidate) => candidate.id === currentProjectId)
    : undefined;

  if (!project) return null;

  const exportTaskTsv = () => {
    try {
      const fileName = buildTaskTsvFileName(project.name, new Date());
      const tsv = buildTaskTsv(tasks, resources, dailyLogs, taskStatusLogs);
      const url = URL.createObjectURL(
        new Blob([`\uFEFF${tsv}`], {
          type: 'text/tab-separated-values;charset=utf-8',
        }),
      );

      try {
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = fileName;
        anchor.click();
      } finally {
        URL.revokeObjectURL(url);
      }

      notify({
        tone: 'success',
        message: 'タスク一覧を書き出しました',
        detail: fileName,
      });
    } catch (error) {
      notify({
        tone: 'error',
        message: 'タスク一覧の書き出しに失敗しました',
        detail: describeError(error),
      });
    }
  };

  return (
    <button
      type="button"
      onClick={exportTaskTsv}
      className={className}
    >
      <Table className="w-4 h-4" />
      タスク出力
    </button>
  );
}

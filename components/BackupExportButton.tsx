'use client';

import { Download } from 'lucide-react';
import { describeError, notify } from '@/lib/notifications';
import {
  buildBackup,
  buildBackupFileName,
  serializeBackup,
} from '@/lib/projectBackup';
import { useStore } from '@/lib/store';

const defaultClassName = 'px-3 py-1.5 flex items-center gap-1.5 text-sm font-medium bg-white border border-slate-300 rounded-md hover:bg-slate-50 text-slate-700 transition-colors shadow-sm';

export function BackupExportButton({ className = defaultClassName }: { className?: string }) {
  const tasks = useStore((state) => state.tasks);
  const resources = useStore((state) => state.resources);
  const dailyLogs = useStore((state) => state.dailyLogs);
  const taskStatusLogs = useStore((state) => state.taskStatusLogs);
  const dailyScrumRecords = useStore((state) => state.dailyScrumRecords);
  const nonTaskLogs = useStore((state) => state.nonTaskLogs);
  const countermeasures = useStore((state) => state.countermeasures);
  const feverHistory = useStore((state) => state.feverHistory);
  const feverZones = useStore((state) => state.feverZones);
  const bufferConfig = useStore((state) => state.bufferConfig);
  const projectStartDate = useStore((state) => state.projectStartDate);
  const workingHoursPerDay = useStore((state) => state.workingHoursPerDay);
  const ganttSettings = useStore((state) => state.ganttSettings);
  const globalUsers = useStore((state) => state.globalUsers);
  const currentProjectId = useStore((state) => state.currentProjectId);
  const projects = useStore((state) => state.projects);
  const project = currentProjectId
    ? projects.find((candidate) => candidate.id === currentProjectId)
    : undefined;

  if (!project) return null;

  const exportBackup = () => {
    try {
      const backup = buildBackup({
        project,
        globalUsers,
        tasks,
        resources,
        dailyLogs,
        taskStatusLogs,
        dailyScrumRecords,
        countermeasures,
        nonTaskLogs,
        feverHistory,
        feverZones,
        bufferConfig,
        projectStartDate,
        workingHoursPerDay,
        ganttSettings,
      });
      const fileName = buildBackupFileName(project.name, new Date());
      const url = URL.createObjectURL(
        new Blob([serializeBackup(backup)], { type: 'application/json' }),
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
        message: 'バックアップを保存しました',
        detail: fileName,
      });
    } catch (error) {
      notify({
        tone: 'error',
        message: 'バックアップの保存に失敗しました',
        detail: describeError(error),
      });
    }
  };

  return (
    <button
      type="button"
      onClick={exportBackup}
      className={className}
    >
      <Download className="w-4 h-4" />
      バックアップ
    </button>
  );
}

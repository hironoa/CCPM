'use client';

import { FileDown, Upload } from 'lucide-react';
import { BackupExportButton } from '@/components/BackupExportButton';
import { BackupRestoreButton } from '@/components/BackupRestoreButton';
import { HeaderMenu } from '@/components/HeaderMenu';
import { TaskTsvExportButton } from '@/components/TaskTsvExportButton';

const menuItemClassName = 'w-full flex items-center gap-2 px-3 py-2 text-sm text-slate-700 hover:bg-slate-50 rounded-md transition-colors';

export function DataMenu({ onImport }: { onImport: () => void }) {
  return (
    <HeaderMenu label="データ" icon={FileDown}>
      <div className="space-y-1">
        <button
          type="button"
          onClick={onImport}
          className={menuItemClassName}
        >
          <Upload className="w-4 h-4" />
          インポート
        </button>
        <BackupExportButton className={menuItemClassName} />
        <BackupRestoreButton className={menuItemClassName} />
        <TaskTsvExportButton className={menuItemClassName} />
      </div>
    </HeaderMenu>
  );
}

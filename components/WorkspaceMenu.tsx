'use client';

import { Database, FolderSync } from 'lucide-react';
import { HeaderMenu } from '@/components/HeaderMenu';
import { useStore } from '@/lib/store';

export function WorkspaceMenu() {
  const currentUserId = useStore((state) => state.currentUserId);
  const setCurrentUserId = useStore((state) => state.setCurrentUserId);
  const globalUsers = useStore((state) => state.globalUsers);
  const storageProviderId = useStore((state) => state.storageProviderId);
  const switchStorageProvider = useStore((state) => state.switchStorageProvider);
  const storageConnectedPath = useStore((state) => state.storageConnectedPath);
  const storageNeedsReconnect = useStore((state) => state.storageNeedsReconnect);

  return (
    <div className="relative shrink-0">
      <HeaderMenu label="ワークスペース" icon={Database}>
        <div className="space-y-3">
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-slate-500">ユーザー</span>
            <select
              value={currentUserId || ''}
              onChange={(e) => setCurrentUserId(e.target.value)}
              className="w-full h-8 text-sm font-medium border border-slate-200 rounded-md px-2 focus:outline-none focus:ring-2 focus:ring-blue-500/50"
            >
              <option value="">未選択</option>
              {globalUsers.map((user) => (
                <option key={user.id} value={user.id}>{user.name}</option>
              ))}
            </select>
          </label>

          <div>
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-slate-500">保存先</span>
              <select
                value={storageProviderId || 'local'}
                onChange={(e) => {
                  const val = e.target.value;
                  if (val === 'file') {
                    switchStorageProvider('file');
                  } else {
                    switchStorageProvider(val);
                  }
                }}
                className="w-full h-8 text-sm font-medium border border-slate-200 rounded-md px-2 focus:outline-none focus:ring-2 focus:ring-blue-500/50"
              >
                <option value="local">ブラウザ内部保存</option>
                <option value="file">ローカル/共有フォルダ連携</option>
              </select>
            </label>
            {storageProviderId === 'file' && storageConnectedPath && (
              <div className="mt-2 flex items-center gap-1.5 text-xs text-slate-500 font-medium bg-slate-100 px-2 py-1 rounded" title={`接続中フォルダ: ${storageConnectedPath}`}>
                <FolderSync className="w-3.5 h-3.5 text-blue-500" />
                <span className="truncate max-w-[150px]">{storageConnectedPath}</span>
              </div>
            )}
            {storageNeedsReconnect && (
              <button
                type="button"
                onClick={() => switchStorageProvider('file')}
                className="mt-2 text-xs font-medium text-amber-700 bg-amber-50 border border-amber-200 px-2 py-1 rounded"
              >
                共有フォルダへ再接続
              </button>
            )}
          </div>
        </div>
      </HeaderMenu>
      {storageNeedsReconnect && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute right-1 top-1 h-2 w-2 rounded-full bg-amber-500"
        />
      )}
    </div>
  );
}

'use client';
import { useState, useEffect, useRef } from 'react';
import { endUndoGroup, setUndoGroupKeyProvider, useStore } from '@/lib/store';
import { describeBufferConfigChange } from '@/lib/bufferConfigNotice';
import { Sun, Eye, ClipboardCheck, LayoutDashboard, GanttChartSquare, Network, KanbanSquare, TrendingUp, Users, ListTree, LineChart, MessageCircle, Clock, Wand2, History, CheckCircle2, ChevronLeft, ChevronRight, ChevronDown, Settings, AlertTriangle, Undo2, Redo2 } from 'lucide-react';
import dynamic from 'next/dynamic';
import KanbanView from '@/components/KanbanView';
import FeverView from '@/components/FeverView';
import ResourceView from '@/components/ResourceView';
import WbsView from '@/components/WbsView';
import DashboardView from '@/components/DashboardView';
import TodayView from '@/components/TodayView';
import MorningMeetingView from '@/components/MorningMeetingView';
import WatchView from '@/components/WatchView';
import DailyScrumView from '@/components/DailyScrumView';
import ImportModal from '@/components/ImportModal';
import { useImportUiStore } from '@/lib/importUiStore';
import { useScheduleUiStore } from '@/lib/scheduleUiStore';
import ProjectSettingsModal from '@/components/ProjectSettingsModal';
import LogsView from '@/components/LogsView';
import VersionsView from '@/components/VersionsView';
import ConflictCenterView from '@/components/ConflictCenterView';
import { SyncStatus } from '@/components/SyncStatus';
import { SaveStatus } from '@/components/SaveStatus';
import { SaveFailureBanner } from '@/components/SaveFailureBanner';
import { NotificationToasts } from '@/components/NotificationToasts';
import { StaleOutboxNotice } from '@/components/StaleOutboxNotice';
import { isCollaborativeAdapter, storageManager } from '@/lib/storage';
import { WorkspaceSyncService } from '@/lib/collaboration/sync-service';
import { startWorkspaceSync } from '@/lib/collaboration/sync-lifecycle';
import { buildProjectPayload } from '@/lib/projectPayload';
import { SharedFolderMigrationModal } from '@/components/SharedFolderMigrationModal';
import { Dialog } from '@/components/Dialog';
import { WorkspaceMenu } from '@/components/WorkspaceMenu';
import { DataMenu } from '@/components/DataMenu';
import type { MigrationPlan } from '@/lib/collaboration/migration';
import { NAV_GROUPS } from '@/lib/navGroups';
import { loadSidebarOpen, saveSidebarOpen } from '@/lib/preferences';
import { AppShellSkeleton, ViewSkeleton } from '@/components/Skeleton';

const TimesheetView = dynamic(() => import('@/components/TimesheetView'), {
  ssr: false,
  loading: () => <ViewSkeleton />,
});

const GanttView = dynamic(() => import('@/components/GanttView'), {
  ssr: false,
  loading: () => <ViewSkeleton />,
});
const PertView = dynamic(() => import('@/components/PertView'), {
  ssr: false,
  loading: () => <ViewSkeleton />,
});
const EvmView = dynamic(() => import('@/components/EvmView'), {
  ssr: false,
  loading: () => <ViewSkeleton />,
});

export default function Home() {
  const { canUndo, canRedo, undo, redo, isLoading, restoreStorageProvider, activeView, setActiveView, storageProviderId, projects, currentProjectId, currentProjectName, switchProject, createProject, updateProjectName, deleteProject } = useStore();
  const [isSidebarOpen, setIsSidebarOpen] = useState(true);
  const { isOpen: isImportModalOpen, initialText: importInitialText, openImport, closeImport } = useImportUiStore();
  const { isOpen: isScheduleModalOpen, openSchedule, closeSchedule } = useScheduleUiStore();
  const [isSettingsModalOpen, setIsSettingsModalOpen] = useState(false);
  const [isNewProjectModalOpen, setIsNewProjectModalOpen] = useState(false);
  const [isRenameProjectModalOpen, setIsRenameProjectModalOpen] = useState(false);
  const [newProjectName, setNewProjectName] = useState("");
  const [reduceEstimateRatio, setReduceEstimateRatio] = useState<string>("50");
  const [enableCcpmMode, setEnableCcpmMode] = useState(false);
  const workingHoursPerDay = useStore((state) => state.workingHoursPerDay);
  const bufferConfig = useStore((state) => state.bufferConfig);
  const bufferConfigChange = describeBufferConfigChange({
    enableCcpmMode,
    currentType: bufferConfig.type,
    currentRatio: bufferConfig.ratio,
    nextRatio: Number(reduceEstimateRatio) || 50,
  });
  const [localWorkingHours, setLocalWorkingHours] = useState<string>("6");
  const [isProjectSelectorOpen, setIsProjectSelectorOpen] = useState(false);
  const syncServiceRef = useRef<WorkspaceSyncService | null>(null);
  const [migrationPlan, setMigrationPlan] = useState<MigrationPlan | null>(null);
  const [isMigrating, setIsMigrating] = useState(false);
  const [migrationError, setMigrationError] = useState<string | null>(null);

  useEffect(() => {
    const groupedInputTypes = new Set(['text', 'number', 'search', 'tel', 'url', 'email', 'date', 'time', 'range']);
    setUndoGroupKeyProvider(() => {
      const element = document.activeElement;
      if (element instanceof HTMLTextAreaElement) return element;
      if (element instanceof HTMLInputElement && groupedInputTypes.has(element.type)) return element;
      return null;
    });
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.altKey || !(event.ctrlKey || event.metaKey)) return;
      const target = event.target;
      if (target instanceof Element &&
          (target.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"], [contenteditable="plaintext-only"]') ||
           (target instanceof HTMLElement && target.isContentEditable))) return;
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      const key = event.key.toLowerCase();
      if (key === 'z') {
        event.preventDefault();
        if (event.shiftKey) redo();
        else undo();
      } else if (key === 'y' && event.ctrlKey && !event.shiftKey) {
        event.preventDefault();
        redo();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('focusout', endUndoGroup);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('focusout', endUndoGroup);
      setUndoGroupKeyProvider(null);
    };
  }, [undo, redo]);

  useEffect(() => {
    setIsSidebarOpen(loadSidebarOpen(window.localStorage));
  }, []);

  useEffect(() => {
    if (isScheduleModalOpen) {
      setLocalWorkingHours(String(workingHoursPerDay || 6));
    }
  }, [isScheduleModalOpen, workingHoursPerDay]);

  useEffect(() => {
    restoreStorageProvider();
  }, [restoreStorageProvider]);

  useEffect(() => {
    const service = startWorkspaceSync(
      storageManager.getAdapter(),
      currentProjectId,
      (adapter) => new WorkspaceSyncService(adapter, {
        onOperations: (operations) => useStore.getState().applyRemoteOperations(operations),
        onStatus: (status) => useStore.getState().setSyncStatus(status),
        onConflicts: (conflicts) => useStore.getState().setConflicts(conflicts),
        getProjectSnapshotData: () => buildProjectPayload(useStore.getState()),
        onStaleOutbox: (operations) => useStore.getState().setStaleOutboxOperations(operations),
        onSnapshotGeneration: (projectId, generation) => useStore.getState().setCollaborationGeneration(projectId, generation),
      }),
    );
    syncServiceRef.current = service;
    const handleFocus = () => {
      if (currentProjectId) void service?.syncOnFocus(currentProjectId).catch(() => undefined);
    };
    window.addEventListener('focus', handleFocus);
    return () => {
      window.removeEventListener('focus', handleFocus);
      if (syncServiceRef.current === service) syncServiceRef.current = null;
      service?.stop();
    };
  }, [currentProjectId, storageProviderId]);

  useEffect(() => {
    let cancelled = false;
    const adapter = storageManager.getAdapter();
    if (!currentProjectId || !isCollaborativeAdapter(adapter) || !adapter.planLegacyMigration) {
      setMigrationPlan(null);
      return;
    }
    void adapter.planLegacyMigration(currentProjectId).then((plan) => {
      if (!cancelled) setMigrationPlan(plan);
    }).catch((error) => {
      if (!cancelled) setMigrationError(error instanceof Error ? error.message : String(error));
    });
    return () => { cancelled = true; };
  }, [currentProjectId, storageProviderId]);

  const executeSharedFolderMigration = async () => {
    if (!migrationPlan) return;
    const adapter = storageManager.getAdapter();
    if (!isCollaborativeAdapter(adapter) || !adapter.executeLegacyMigration) return;
    setIsMigrating(true);
    setMigrationError(null);
    try {
      await adapter.executeLegacyMigration(migrationPlan);
      useStore.getState().setCollaborationGeneration(
        migrationPlan.legacy.projectId,
        migrationPlan.snapshot.syncGeneration,
      );
      setMigrationPlan(null);
    } catch (error) {
      setMigrationError(error instanceof Error ? error.message : String(error));
    } finally {
      setIsMigrating(false);
    }
  };

  if (isLoading) {
    return <AppShellSkeleton />;
  }

  const navItems = [
    { id: 'today', label: 'きょう', icon: Sun },
    { id: 'meeting', label: '朝会', icon: ClipboardCheck },
    { id: 'watch', label: '見守り', icon: Eye },
    { id: 'dashboard', label: 'ダッシュボード', icon: LayoutDashboard },
    { id: 'wbs', label: 'WBS', icon: ListTree },
    { id: 'pert', label: 'PERT図', icon: Network },
    { id: 'resources', label: 'リソース負荷', icon: Users },
    { id: 'gantt', label: 'ガントチャート', icon: GanttChartSquare },
    { id: 'kanban', label: 'かんばん', icon: KanbanSquare },
    { id: 'timesheet', label: 'タイムシート', icon: Clock },
    { id: 'scrum', label: 'デイリースクラム', icon: MessageCircle },
    { id: 'evm', label: 'EVMチャート', icon: LineChart },
    { id: 'fever', label: 'フィーバーチャート', icon: TrendingUp },
    { id: 'logs', label: 'すべてのログ', icon: History },
    { id: 'versions', label: '履歴管理', icon: Clock },
    { id: 'conflicts', label: '競合センター', icon: AlertTriangle },
  ] as const;
  const navItemsById = new Map(
    navItems.map((item) => [item.id, item] as const),
  );

  return (
    <div className="flex h-screen bg-[#f8fafc] text-slate-900 overflow-hidden font-sans selection:bg-blue-100 selection:text-blue-900">
      {/* Sidebar */}
      {/* 開閉ボタンが本文側へはみ出すため、サイドバーはヘッダー（z-[150]）より上に置く。
          重なりの序列は 本文 <= z-[100] < ヘッダー z-[150] < サイドバー z-[160] < モーダル z-[200]。 */}
      <div className={`${isSidebarOpen ? 'w-64' : 'w-20'} transition-all duration-300 bg-white border-r border-slate-200/70 flex flex-col items-center py-6 z-[160] relative shrink-0`}>
        <button
          onClick={() => {
            const nextIsSidebarOpen = !isSidebarOpen;
            setIsSidebarOpen(nextIsSidebarOpen);
            saveSidebarOpen(window.localStorage, nextIsSidebarOpen);
          }}
          className="absolute -right-3.5 top-8 bg-white border border-slate-200 text-slate-400 hover:text-slate-600 rounded-full p-1 shadow-sm hover:bg-slate-50 z-50 flex items-center justify-center transition-colors"
        >
          {isSidebarOpen ? <ChevronLeft className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
        </button>
        <div className={`flex items-center gap-3 mb-4 w-full transition-all duration-300 ${isSidebarOpen ? 'px-6' : 'px-4 justify-center'}`}>
          <div className="w-8 h-8 shrink-0 rounded-lg bg-gradient-to-br from-blue-600 to-indigo-600 flex items-center justify-center shadow-md shadow-blue-500/20">
             <ListTree className="w-4 h-4 text-white" />
          </div>
          {isSidebarOpen && <span className="font-bold tracking-tight text-slate-800 truncate animate-in fade-in zoom-in duration-300">CCPM Flow</span>}
        </div>

        {isSidebarOpen && (
          <div className="w-full px-4 mb-6 relative">
            <button
              onClick={() => {
                void syncServiceRef.current?.syncNow({ kind: 'workspace' }).catch(() => undefined);
                setIsProjectSelectorOpen(!isProjectSelectorOpen);
              }}
              className="w-full flex items-center justify-between gap-2 px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm text-slate-700 hover:bg-slate-100 transition-colors"
            >
              <span className="truncate font-medium">{currentProjectName || "プロジェクト選択"}</span>
              <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
            </button>
            {isProjectSelectorOpen && (
              <div className="absolute top-full left-4 right-4 mt-1 bg-white border border-slate-200 rounded-lg shadow-lg overflow-hidden z-50 py-1">
                <div className="max-h-48 overflow-y-auto">
                  {projects.map(p => (
                    <div key={p.id} className={`w-full flex items-center justify-between px-3 py-2 text-sm hover:bg-blue-50 transition-colors ${p.id === currentProjectId ? 'bg-blue-50' : ''}`}>
                      <button
                        onClick={() => {
                          switchProject(p.id);
                          setIsProjectSelectorOpen(false);
                        }}
                        className={`flex-1 text-left ${p.id === currentProjectId ? 'text-blue-700 font-medium' : 'text-slate-600 hover:text-blue-700'}`}
                      >
                        {p.name}
                      </button>
                      {p.id === currentProjectId && (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            setNewProjectName(p.name);
                            setIsRenameProjectModalOpen(true);
                            setIsProjectSelectorOpen(false);
                          }}
                          className="text-slate-400 hover:text-blue-600 px-2 flex-shrink-0"
                          title="プロジェクト名を変更"
                        >
                          <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" />
                          </svg>
                        </button>
                      )}
                    </div>
                  ))}
                </div>
                <div className="border-t border-slate-100 pt-1 mt-1">
                  <button
                    onClick={() => {
                      setIsNewProjectModalOpen(true);
                      setIsProjectSelectorOpen(false);
                    }}
                    className="w-full text-left px-3 py-2 text-sm text-blue-600 hover:bg-blue-50 font-medium flex items-center gap-2"
                  >
                    + 新規プロジェクト
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        <nav className="flex-1 w-full px-3 space-y-1 overflow-y-auto overflow-x-hidden flex flex-col" style={{ scrollbarWidth: 'none' }}>
          {NAV_GROUPS.map((group, groupIndex) => (
            <div
              key={group.label ?? 'dashboard'}
              className={isSidebarOpen && groupIndex > 0 ? 'mt-4' : undefined}
            >
              {isSidebarOpen && group.label && (
                <div className="px-3 pb-1 pt-2 text-xs font-semibold tracking-wide text-slate-500">
                  {group.label}
                </div>
              )}
              {!isSidebarOpen && groupIndex > 0 && (
                <div className="mx-2 my-2 border-t border-slate-200/70" />
              )}
              <div className="space-y-1">
                {group.items.map((itemId) => {
                  const item = navItemsById.get(itemId);
                  if (!item) return null;

                  const isActive = activeView === item.id;
                  return (
                    <button
                      key={item.id}
                      onClick={() => setActiveView(item.id)}
                      title={!isSidebarOpen ? item.label : undefined}
                      className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg transition-all duration-200 text-sm font-medium ${
                        isActive
                          ? 'bg-blue-50 text-blue-700 shadow-sm shadow-blue-100/50 border border-blue-100/50'
                          : 'text-slate-500 hover:bg-slate-50 hover:text-slate-900 border border-transparent'
                      } ${!isSidebarOpen ? 'justify-center' : ''}`}
                    >
                      <item.icon className={`w-5 h-5 shrink-0 ${isActive ? 'text-blue-600' : 'text-slate-400'}`} />
                      {isSidebarOpen && <span className="truncate">{item.label}</span>}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>
      </div>

      {/* Main Content */}
      <main className="flex-1 flex flex-col relative overflow-hidden bg-[#f8fafc]">
        {/* ヘッダーは sticky なので積み重ね文脈を作る。各ビューのツールバーは最大 z-[100]
            （WbsView / GanttView）まで使うため、それを超える値でないとヘッダーメニューの
            パネルが本文の下へ潜る。モーダルの z-[200] には負けたままにしておく。 */}
        <header className="min-h-[64px] py-3 border-b border-slate-200/70 flex flex-wrap items-center gap-4 px-8 shrink-0 z-[150] bg-white/60 backdrop-blur-md sticky top-0 justify-between">
          <div className="flex items-center gap-2">
            <h1 className="text-base font-semibold text-slate-800 tracking-tight">
               {navItems.find(i => i.id === activeView)?.label || 'ダッシュボード'}
            </h1>
            {activeView === 'gantt' && <span className="ml-2 text-xs font-medium bg-blue-100/50 text-blue-700 px-2 py-0.5 rounded-full border border-blue-200/50">Interactive</span>}
            <SaveStatus />
            <SyncStatus />
            <StaleOutboxNotice />
          </div>
          {/* overflow-x-auto は付けないこと。overflow-y も auto になり、
              ドロップダウンのパネルがヘッダーの高さで縦に切り落とされる。
              要素が収まらない場合は header の flex-wrap で折り返す。 */}
          <div className="flex items-center gap-3 ml-auto shrink-0">
             <button
                type="button"
                onClick={undo}
                disabled={!canUndo}
                title="元に戻す (Ctrl+Z)"
                aria-label="元に戻す (Ctrl+Z)"
                className="p-1.5 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-md transition-colors disabled:opacity-40 disabled:pointer-events-none"
             >
                <Undo2 className="w-5 h-5" />
             </button>
             <button
                type="button"
                onClick={redo}
                disabled={!canRedo}
                title="やり直す (Ctrl+Y)"
                aria-label="やり直す (Ctrl+Y)"
                className="p-1.5 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-md transition-colors disabled:opacity-40 disabled:pointer-events-none"
             >
                <Redo2 className="w-5 h-5" />
             </button>
             <WorkspaceMenu />
             <DataMenu onImport={() => openImport()} />
             <button
                onClick={openSchedule}
                className="px-3 py-1.5 flex items-center gap-1.5 text-sm font-medium bg-blue-600 border border-blue-600 rounded-md hover:bg-blue-700 text-white transition-colors shadow-sm"
             >
                <Wand2 className="w-4 h-4" />
                自動計画
             </button>
             <button
                onClick={() => setIsSettingsModalOpen(true)}
                className="p-1.5 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-md transition-colors"
                title="プロジェクト設定"
             >
                <Settings className="w-5 h-5" />
             </button>
          </div>
        </header>
        <SaveFailureBanner />
        <div className="flex-1 flex flex-col min-h-0 relative bg-white">
           {activeView === 'today' && <TodayView />}
           {activeView === 'meeting' && <MorningMeetingView />}
           {activeView === 'watch' && <WatchView />}
           {activeView === 'dashboard' && <DashboardView />}
           {activeView === 'wbs' && <WbsView />}
           {activeView === 'gantt' && <GanttView />}
           {activeView === 'pert' && <PertView />}
           {activeView === 'kanban' && <KanbanView />}
           {activeView === 'fever' && <FeverView />}
           {activeView === 'evm' && <EvmView />}
           {activeView === 'scrum' && <DailyScrumView />}
           {activeView === 'resources' && <ResourceView />}
           {activeView === 'timesheet' && <TimesheetView />}
           {activeView === 'logs' && <LogsView />}
           {activeView === 'versions' && <VersionsView />}
           {activeView === 'conflicts' && <ConflictCenterView />}
        </div>
        {isImportModalOpen && <ImportModal key={currentProjectId} isOpen initialText={importInitialText} onClose={closeImport} />}
        <ProjectSettingsModal isOpen={isSettingsModalOpen} onClose={() => setIsSettingsModalOpen(false)} />
        <NotificationToasts />
        {migrationPlan && (
          <SharedFolderMigrationModal
            plan={migrationPlan}
            migrating={isMigrating}
            error={migrationError}
            onMigrate={() => { void executeSharedFolderMigration(); }}
            onLater={() => setMigrationPlan(null)}
          />
        )}

        <Dialog
          isOpen={isScheduleModalOpen}
          onClose={closeSchedule}
          title="自動計画の実行"
          width="md"
        >
                <div className="mt-2 text-sm text-slate-600 mb-6 space-y-4">
                  <p>
                    WBSとPERTの依存関係、及びリソースの割り当てから自動的にスケジュールを計画します。<br/>
                    <span className="text-red-500 font-medium">※現在の開始日・終了日の手動指定はリセットされ、タスクが重ならないように上書きされます。</span>
                  </p>
                  
                  <div className="bg-slate-50 p-4 rounded-lg border border-slate-200">
                    <label className="flex items-start gap-3 cursor-pointer">
                      <input 
                        type="checkbox"
                        checked={enableCcpmMode}
                        onChange={(e) => setEnableCcpmMode(e.target.checked)}
                        className="mt-1 w-4 h-4 text-blue-600 rounded focus:ring-blue-500"
                      />
                      <div>
                        <div className="font-medium text-slate-800">CCPMモード (見積縮小とバッファ化)</div>
                        <div className="text-xs text-slate-500 mt-1">タスクの見積もり時間を一定割合削減し、削減分をバッファとして統合します。</div>
                      </div>
                    </label>
                    {enableCcpmMode && (
                      <>
                        <div className="mt-3 ml-7 flex items-center gap-2">
                          <span className="text-sm text-slate-700">削減の割合:</span>
                          <input
                            type="number"
                            min="0"
                            max="99"
                            value={reduceEstimateRatio}
                            onChange={(e) => setReduceEstimateRatio(e.target.value)}
                            className="w-20 px-2 py-1 text-sm border border-slate-300 rounded focus:border-blue-500 outline-none"
                          />
                          <span className="text-sm text-slate-700">%</span>
                        </div>
                        {bufferConfigChange.kind !== 'none' && (
                          <div className="mt-3 ml-7 flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-700">
                            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                            <p>
                              {bufferConfigChange.kind === 'type'
                                ? <>プロジェクトバッファの計算方式が『{bufferConfigChange.fromLabel}』から『比率 {bufferConfigChange.ratio}%』へ変更されます。現在の『{bufferConfigChange.fromLabel}』の設定は使われなくなります。</>
                                : <>プロジェクトバッファの比率が {bufferConfigChange.fromRatio}% から {bufferConfigChange.toRatio}% へ変更されます。</>}
                            </p>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                </div>

                <div className="flex justify-end gap-3">
                  <button
                    onClick={closeSchedule}
                    className="px-4 py-2 rounded-md border border-slate-200 font-medium text-slate-700 hover:bg-slate-50 transition-colors"
                  >
                    キャンセル
                  </button>
                  <button
                    onClick={() => {
                      const ratioObj = enableCcpmMode ? { reduceEstimateRatio: Number(reduceEstimateRatio) || 50 } : undefined;
                      const store = useStore.getState();
                      if (enableCcpmMode) {
                         const currentRatio = Number(reduceEstimateRatio) || 50;
                         // CCPMモード時、期日(endDate)によるバッファ計算ではなく、
                         // 削ぎ落とした割合に応じた比率計算(ratio)へモードを切り替えることで
                         // "集めた時間の半分" がプロジェクトバッファとして正しく確保されるようにする
                         // この切り替えは自動計画モーダルで事前に利用者へ提示している。
                         store.setBufferConfig({ ...store.bufferConfig, type: 'ratio', ratio: currentRatio });
                         // 事前提示した比率設定を使って自動計画を続行する。
                      }
                      store.autoSchedule(ratioObj);
                      closeSchedule();
                    }}
                    className="px-4 py-2 rounded-md bg-blue-600 font-medium text-white hover:bg-blue-700 transition-colors"
                  >
                    実行する
                  </button>
                </div>
        </Dialog>

        <Dialog
          isOpen={isNewProjectModalOpen}
          onClose={() => {
            setIsNewProjectModalOpen(false);
            setNewProjectName("");
          }}
          title="新規プロジェクト"
          width="sm"
        >
                <input
                  type="text"
                  value={newProjectName}
                  onChange={(e) => setNewProjectName(e.target.value)}
                  placeholder="プロジェクト名を入力..."
                  className="mt-4 w-full px-3 py-2 border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500/50 mb-6"
                  autoFocus
                />
                <div className="flex justify-end gap-3">
                  <button
                    onClick={() => {
                      setIsNewProjectModalOpen(false);
                      setNewProjectName("");
                    }}
                    className="px-4 py-2 rounded-md border border-slate-200 font-medium text-slate-700 hover:bg-slate-50 transition-colors"
                  >
                    キャンセル
                  </button>
                  <button
                    onClick={() => {
                      if (newProjectName.trim()) {
                        createProject(newProjectName.trim());
                        setIsNewProjectModalOpen(false);
                        setNewProjectName("");
                      }
                    }}
                    disabled={!newProjectName.trim()}
                    className="px-4 py-2 rounded-md bg-blue-600 font-medium text-white hover:bg-blue-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    作成する
                  </button>
                </div>
        </Dialog>

        <Dialog
          isOpen={isRenameProjectModalOpen}
          onClose={() => {
            setIsRenameProjectModalOpen(false);
            setNewProjectName("");
          }}
          title="プロジェクト名の変更"
          width="sm"
        >
                <input
                  type="text"
                  value={newProjectName}
                  onChange={(e) => setNewProjectName(e.target.value)}
                  placeholder="プロジェクト名を入力..."
                  className="mt-4 w-full px-3 py-2 border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500/50 mb-6"
                  autoFocus
                />
                <div className="flex justify-end gap-3">
                  <button
                    onClick={() => {
                      setIsRenameProjectModalOpen(false);
                      setNewProjectName("");
                    }}
                    className="px-4 py-2 rounded-md border border-slate-200 font-medium text-slate-700 hover:bg-slate-50 transition-colors"
                  >
                    キャンセル
                  </button>
                  <button
                    onClick={() => {
                      if (newProjectName.trim() && currentProjectId) {
                        updateProjectName(currentProjectId, newProjectName.trim());
                        setIsRenameProjectModalOpen(false);
                        setNewProjectName("");
                      }
                    }}
                    disabled={!newProjectName.trim() || !currentProjectId}
                    className="px-4 py-2 rounded-md bg-blue-600 font-medium text-white hover:bg-blue-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    保存する
                  </button>
                </div>
        </Dialog>
      </main>
    </div>
  );
}

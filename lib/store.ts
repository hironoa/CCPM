import { roundWorkHours, sumWorkHours } from "./workHoursMath.ts";
import { getParentTaskIds } from "./taskHierarchy.ts";
import { getHistoricalTaskMetrics } from "./evmTaskMetrics.ts";
import { clearReopenedActualEnd, getActualDates, validateActualDateUpdates } from "./actualDates.ts";
import { parseLocalDate, toLocalDateStr } from "./todayTasks.ts";
import { QUANTITY_FIELDS, synchronizeQuantityDone, quantityProgressUpdates, laterQuantityConflict, deriveQuantityStatus, quantityStatusForDate } from "./quantityProgress.ts";
import { removeParentEstimateFlags } from "./estimateStatus.ts";
import { create } from "zustand";
import { normalizeAssigneeName, resolveAssigneeDraft } from "./assigneeInput.ts";
import type { TaskImportRow, TaskImportParseResult } from "./taskImport.ts";
import { UndoHistory } from "./undoHistory.ts";
import { v4 as uuidv4 } from "uuid";
// ドメイン型とカレンダー計算は lib/types.ts と lib/scheduling/calendar.ts へ移した。
// 既存の import（26ファイル）を変更せずに済むよう、ここから再 export する。
export type {
  TaskStatus,
  TaskType,
  TaskIssue,
  Task,
  Resource,
  DailyLog,
  TaskStatusLog,
  DailyScrumRecord,
  Countermeasure,
  NonTaskLog,
  ColumnDef,
  ProjectVersion,
  ProjectInfo,
  GlobalUser,
  BufferConfig,
} from "./types.ts";
export { getTaskPredecessorIds } from "./types.ts";
export {
  isWorkingDay,
  snapToWorkingDay,
  snapToWorkingDayBackward,
  addWorkingHoursMs,
  subWorkingHoursMs,
  getWorkingHoursDiff,
} from "./scheduling/calendar.ts";

// store.ts の内部でも使うため、値としても取り込む
import type {
  TaskStatus,
  TaskType,
  TaskIssue,
  Task,
  Resource,
  DailyLog,
  TaskStatusLog,
  DailyScrumRecord,
  Countermeasure,
  NonTaskLog,
  ColumnDef,
  ProjectVersion,
  ProjectInfo,
  GlobalUser,
  BufferConfig,
} from "./types.ts";
import { getTaskPredecessorIds } from "./types.ts";
import {
  isWorkingDay,
  snapToWorkingDay,
  snapToWorkingDayBackward,
  addWorkingHoursMs,
  subWorkingHoursMs,
  getWorkingHoursDiff,
  setWorkingHoursPerDayProvider,
} from "./scheduling/calendar.ts";
import {
  assertAcyclicLeafDependencies,
  assertSchedulableDependencies,
} from "./scheduling/dependencies.ts";
import { getFeverMetricsAtDateIndexed } from "./scheduling/feverMetrics.ts";
import { calculateSchedule } from "./scheduling/cpm.ts";
import { levelResources } from "./scheduling/levelResources.ts";
import {
  calculateProjectBufferHours,
  insertFeedingBuffers,
  removeFeedingBuffers,
} from "./scheduling/buffers.ts";

// カレンダー計算は稼働時間の既定値をプロジェクト設定から取る。移設前はストアを直接
// 読んでいたが、循環参照になるため供給元の差し替えに変えた。ここで配線する。
setWorkingHoursPerDayProvider(() => useStore.getState().workingHoursPerDay);
import { isCollaborativeAdapter, storageManager } from "./storage/index.ts";
import type { PersistenceAdapter } from "./storage/types.ts";
import { syncDailyScrumRecord as reconcileDailyScrumRecord } from "./dailyScrumSync.ts";
import { buildProjectPayload } from "./projectPayload.ts";
import {
  canPinMore,
  MAX_PINNED_VERSIONS,
  pruneVersions,
} from "./versionHistory.ts";
import {
  buildRestoredProjectName,
  type ProjectBackup,
} from "./projectBackup.ts";
import {
  getOrCreateDeviceId,
  loadPreferences,
  savePreferences,
  type UserPreferences,
} from "./preferences.ts";
import type { FieldConflict } from "./collaboration/types";
import type { SyncStatus as CollaborationSyncStatus } from "./collaboration/sync-service";
import type { CollaborationOperation, RevisionVector } from "./collaboration/types";
import { operationOutbox } from "./collaboration/outbox.ts";
import {
  applyProjectOperations,
  applyWorkspaceOperations,
  commitProjectChange,
  commitWorkspaceChange,
  createConflictResolutionOperation,
} from "./collaboration/shared-change.ts";
import { appendCollaborativeVersion } from "./collaboration/history.ts";
import { describeError, notify } from "./notifications.ts";
import {
  editingFieldKey,
  partitionRemoteOperations,
} from "./collaboration/editing-guard.ts";


/**
 * 保存の進行状況。
 * pending は変更を受け付けた直後（書き込み待ち）、failed は保存できていない状態を指す。
 */
export type SaveState = "idle" | "pending" | "saving" | "saved" | "failed";

export interface SaveFailure {
  message: string;
  occurredAt: string;
}


export interface State {
  canUndo: boolean;
  canRedo: boolean;
  undoRevision: number;
  undo: () => void;
  redo: () => void;
  globalUsers: GlobalUser[];
  projects: ProjectInfo[];
  currentProjectId: string | null;
  currentProjectName: string | null;

  tasks: Task[];
  resources: Resource[];
  dailyLogs: DailyLog[];
  taskStatusLogs: TaskStatusLog[];
  dailyScrumRecords: Record<string, DailyScrumRecord>;
  countermeasures: Countermeasure[];
  nonTaskLogs: NonTaskLog[];
  setNoWorkDay: (resourceId: string, date: string, noWork: boolean) => void;
  setNonTaskHours: (resourceId: string, date: string, hours: number | null) => void;
  feverHistory: {
    date: string;
    ccProgress: number;
    bufferConsumption: number;
    pv?: number;
    ev?: number;
    ac?: number;
  }[];
  feverZones: {
    startRed: number;
    startYellow: number;
    endRed: number;
    endYellow: number;
  };
  versions: ProjectVersion[];
  currentUserId: string;
  deviceId: string;
  isLoading: boolean;
  activeView:
    | "today"
    | "meeting"
    | "watch"
    | "dashboard"
    | "wbs"
    | "gantt"
    | "pert"
    | "kanban"
    | "fever"
    | "resources"
    | "evm"
    | "scrum"
    | "timesheet"
    | "logs"
    | "versions"
    | "conflicts";
  conflicts: FieldConflict[];
  syncStatus: CollaborationSyncStatus;
  /** 保存処理の進行状況。利用者へ保存済みかどうかを常に示すために使う。 */
  saveState: SaveState;
  /** 保存が失敗したまま解決していない場合の情報。成功するまで保持する。 */
  saveFailure: SaveFailure | null;
  retrySave: () => void;
  setSyncStatus: (status: CollaborationSyncStatus) => void;
  setConflicts: (conflicts: FieldConflict[]) => void;
  resolveConflict: (conflictId: string, operationId: string) => Promise<void>;
  applyRemoteOperations: (operations: CollaborationOperation[]) => void;
  editingFieldKeys: string[];
  deferredRemoteOperations: CollaborationOperation[];
  beginSharedEditing: (entityType: string, entityId: string, field: string) => void;
  endSharedEditing: (entityType: string, entityId: string, field: string) => void;
  collaborationGeneration: number;
  setCollaborationGeneration: (projectId: string, generation: number) => void;
  staleOutboxOperations: CollaborationOperation[];
  setStaleOutboxOperations: (operations: CollaborationOperation[]) => void;
  discardStaleOutbox: () => Promise<number>;
  projectStartDate: Date;
  workingHoursPerDay: number;
  bufferConfig: BufferConfig;
  ganttSettings: {
    viewMode: "wbs" | "resource";
    columns: ColumnDef[];
    collapsedTasks: string[];
    selectedResources: string[];
  };
  // Workspace Actions
  loadWorkspace: () => Promise<void>;
  createProject: (name: string) => Promise<void>;
  switchProject: (id: string) => Promise<void>;
  updateProjectName: (id: string, name: string) => Promise<void>;
  deleteProject: (id: string) => Promise<void>;
  restoreBackup: (
    backup: ProjectBackup,
  ) => Promise<{ restoredCount: number; lastProjectName: string }>;

  // Global Users Actions
  addGlobalUser: (user: Partial<GlobalUser>) => Promise<GlobalUser>;
  updateGlobalUser: (id: string, updates: Partial<GlobalUser>) => Promise<void>;
  deleteGlobalUser: (id: string) => Promise<void>;

  // Actions
  saveData: () => Promise<void>;
  saveDataNow: () => Promise<void>;
  loadSampleData: () => void;
  setCurrentUserId: (id: string) => void;
  loadUserPreferences: () => void;
  saveUserPreferences: (updates?: Partial<UserPreferences>) => void;
  restoreVersion: (id: string) => void;
  togglePinVersion: (id: string) => void;
  setGanttSettings: (settings: Partial<State["ganttSettings"]>) => void;
  reorderTasks: (activeId: string, overId: string) => void;
  setProjectStartDate: (date: Date) => void;
  setWorkingHoursPerDay: (hours: number) => void;
  setBufferConfig: (config: Partial<State["bufferConfig"]>) => void;
  setFeverZones: (zones: Partial<State["feverZones"]>) => void;
  autoPlaceFeedingBuffers: () => void;
  getProjectBufferHours: () => number;
  addTask: (task: Partial<Task>) => void;
  addTasks: (tasks: Partial<Task>[]) => void;
  updateTask: (
    id: string,
    updates: Partial<Task> & { asOfDate?: string },
  ) => void;
  reorderTask: (
    sourceId: string,
    targetId: string,
    position: "before" | "after" | "inside",
  ) => void;
  reorderTasksMulti: (
    sourceIds: string[],
    targetId: string,
    position: "before" | "after" | "inside",
  ) => void;
  deleteTask: (id: string) => void;
  autoSchedule: (options?: { reduceEstimateRatio?: number }) => void;
  applyWbsUpdates: (entries: { taskId?: string; updates: Partial<Task>; assigneeName?: string }[]) => Promise<number>;
  importTaskRows: (rows: TaskImportRow[], mode: "append" | "replace", durationIssues?: TaskImportParseResult["durationIssues"]) => Promise<void>;
  addResource: (resource: Partial<Resource>) => void;
  updateResource: (id: string, updates: Partial<Resource>) => void;
  deleteResource: (id: string) => void;
  updateDailyLog: (
    taskId: string,
    date: string,
    hours: number,
    startTime?: number,
    resourceId?: string,
  ) => void;
  addDailyLog: (
    taskId: string,
    date: string,
    hours: number,
    startTime: number,
    resourceId?: string,
  ) => void;
  updateDailyLogById: (logId: string, hours: number, startTime: number) => void;
  removeDailyLogById: (logId: string) => void;
  deleteDailyLog: (id: string) => void;
  getOrCreateDailyScrumRecord: (date: string) => DailyScrumRecord;
  syncDailyScrumRecord: (date: string, today: string) => void;
  setDailyPlanTaskIds: (date: string, resourceId: string, planTaskIds: string[]) => void;
  updateDailyScrumPlan: (date: string, resourceId: string, plannedTaskIds: string[], blockedTaskIds: string[]) => void;
  updateDailyScrumGoal: (date: string, resourceId: string, taskId: string, goal: string) => void;
  addCountermeasure: (input: { taskId?: string; action: string; owner: string; dueDate?: string; createdDate: string; escalated?: boolean }) => void;
  /** doneDate に null を渡すと、済んでいない状態へ戻す。 */
  setCountermeasureDone: (id: string, doneDate: string | null) => void;
  deleteCountermeasure: (id: string) => void;
  /** その日の状態ログに、残りが増えた理由を残す。null で消す。その日のログが無ければ何もしない。 */
  setRemainingIncreaseReason: (taskId: string, date: string, reason: string | null) => void;
  addTaskIssue: (taskId: string, text: string) => void;
  resolveTaskIssue: (taskId: string, issueId: string) => void;
  setTaskOnHoldReason: (taskId: string, reason: string) => void;
  toggleTaskFocus: (taskId: string, isFocus: boolean) => void;
  addTaskComment: (taskId: string, text: string) => void;
  removeTaskComment: (taskId: string, commentId: string) => void;
  updateTaskStatusLog: (
    taskId: string,
    date: string,
    progress: number,
    remainingDuration: number,
  ) => void;
  recordFeverSnapshot: (skipSave?: boolean, targetDateStr?: string) => void;
  setActiveView: (view: State["activeView"]) => void;
  recalculateSchedule: (projectStartDate: Date) => void;
  storageProviderId: string;
  storageConnectedPath: string | null;
  storageNeedsReconnect: boolean;
  restoreStorageProvider: () => Promise<void>;
  switchStorageProvider: (id: string, isNew?: boolean) => Promise<void>;
}

// 全体の利用者を先に解決する。プロジェクトのリソースは同期の履歴グループ内で作る。
const findOrCreateAssigneeUser = (state: State, name: string): GlobalUser | Promise<GlobalUser> =>
  state.globalUsers.find((user) => normalizeAssigneeName(user.name) === normalizeAssigneeName(name))
    ?? state.addGlobalUser({ name, defaultCapacity: state.workingHoursPerDay });

const resourceForAssignee = (name: string, user: GlobalUser, hoursPerDay: number): Resource => ({
  id: uuidv4(), name, globalUserId: user.id,
  capacity: user.defaultCapacity ?? hoursPerDay, productivity: 1.0,
});

const computeTaskStatus = (
  taskId: string,
  currentTask: Task,
  dailyLogs: DailyLog[],
  taskStatusLogs: TaskStatusLog[],
): Task => {
  const tDailyLogs = dailyLogs.filter((l) => l.taskId === taskId);
  const actualDuration = sumWorkHours(tDailyLogs);

  const tStatusLogs = taskStatusLogs
    .filter((l) => l.taskId === taskId)
    .sort((a, b) => b.date.localeCompare(a.date));
  let computedProgress = 0;
  let remainingDuration = 0;

  if (tStatusLogs.length > 0) {
    const latestStatusLog = tStatusLogs[0];
    const postLogHours = sumWorkHours(tDailyLogs.filter((l) => l.date > latestStatusLog.date));
    remainingDuration = Math.max(
      0,
      roundWorkHours(latestStatusLog.remainingDuration - postLogHours),
    );
    if (postLogHours === 0) {
      computedProgress = latestStatusLog.progress;
    } else {
      const expected = actualDuration + remainingDuration;
      computedProgress =
        expected > 0 ? Math.round((actualDuration / expected) * 100) : 0;
    }
  } else {
    remainingDuration = Math.max(
      0,
      roundWorkHours((currentTask.duration || 0) - actualDuration),
    );
    const expected = actualDuration + remainingDuration;
    computedProgress =
      expected > 0 ? Math.round((actualDuration / expected) * 100) : 0;
  }

  let progress = computedProgress;

  if (progress >= 100) {
    progress = 100;
    remainingDuration = 0;
  }

  let status = currentTask.status;
  if (progress >= 100) status = "done";
  else if (progress > 0 && status === "todo") status = "in_progress";
  else if (progress < 100 && status === "done") status = "in_progress";
  else if (progress < 100 && status === "on_hold") status = "on_hold";

  if (
    currentTask.status === "done" &&
    currentTask.progress === 100 &&
    progress === 100
  ) {
    status = "done";
  }

  return {
    ...currentTask,
    actualDuration,
    remainingDuration,
    progress,
    status,
  };
};

export const defaultGanttColumns: ColumnDef[] = [
  { id: "name", label: "タスク名", width: 240, visible: true },
  { id: "startDate", label: "開始日", width: 85, visible: false },
  { id: "endDate", label: "終了日", width: 85, visible: false },
  { id: "resource", label: "担当", width: 80, visible: true },
  { id: "progress", label: "進捗", width: 64, visible: true },
  { id: "expected", label: "見積", width: 56, visible: true },
  { id: "actual", label: "実績", width: 64, visible: true },
  { id: "remaining", label: "残時間", width: 64, visible: true },
  { id: "status", label: "状態", width: 80, visible: true },
  { id: "predecessors", label: "先行タスク", width: 100, visible: true },
];

function generateDiffMessage(oldData: any, newData: any): string {
  if (!oldData) return "初期保存";
  const changes: string[] = [];

  const oldTaskMap = new Map(oldData.tasks?.map((t: any) => [t.id, t]) || []);
  const newTaskMap = new Map(newData.tasks?.map((t: any) => [t.id, t]) || []);
  let addedTasks = 0, removedTasks = 0, updatedTasks = 0;
  for (const t of newData.tasks || []) {
    if (!oldTaskMap.has(t.id)) addedTasks++;
    else if (JSON.stringify(oldTaskMap.get(t.id)) !== JSON.stringify(t)) updatedTasks++;
  }
  for (const t of oldData.tasks || []) {
    if (!newTaskMap.has(t.id)) removedTasks++;
  }
  if (addedTasks > 0) changes.push(`タスク追加(${addedTasks})`);
  if (removedTasks > 0) changes.push(`タスク削除(${removedTasks})`);
  if (updatedTasks > 0) changes.push(`タスク更新(${updatedTasks})`);

  const oldLogMap = new Map(oldData.dailyLogs?.map((l: any) => [l.id, l]) || []);
  const newLogMap = new Map(newData.dailyLogs?.map((l: any) => [l.id, l]) || []);
  let addedLogs = 0, removedLogs = 0, updatedLogs = 0;
  for (const l of newData.dailyLogs || []) {
    if (!oldLogMap.has(l.id)) addedLogs++;
    else if (JSON.stringify(oldLogMap.get(l.id)) !== JSON.stringify(l)) updatedLogs++;
  }
  for (const l of oldData.dailyLogs || []) {
    if (!newLogMap.has(l.id)) removedLogs++;
  }
  if (addedLogs > 0) changes.push(`実績追加(${addedLogs})`);
  if (removedLogs > 0) changes.push(`実績削除(${removedLogs})`);
  if (updatedLogs > 0) changes.push(`実績更新(${updatedLogs})`);

  const oldResMap = new Map(oldData.resources?.map((r: any) => [r.id, r]) || []);
  const newResMap = new Map(newData.resources?.map((r: any) => [r.id, r]) || []);
  let addedRes = 0, removedRes = 0, updatedRes = 0;
  for (const r of newData.resources || []) {
    if (!oldResMap.has(r.id)) addedRes++;
    else if (JSON.stringify(oldResMap.get(r.id)) !== JSON.stringify(r)) updatedRes++;
  }
  for (const r of oldData.resources || []) {
    if (!newResMap.has(r.id)) removedRes++;
  }
  if (addedRes > 0) changes.push(`リソース追加(${addedRes})`);
  if (removedRes > 0) changes.push(`リソース削除(${removedRes})`);
  if (updatedRes > 0) changes.push(`リソース更新(${updatedRes})`);

  // 対策と作業以外の時間だけを変えた保存も、版として残す。
  // 残さないと、あとで古い版を復元したときに黙って失われる。
  for (const [field, label] of [["countermeasures", "対策"], ["nonTaskLogs", "作業以外の時間"]] as const) {
    const before = JSON.stringify(oldData[field] ?? []);
    const after = JSON.stringify(newData[field] ?? []);
    if (before !== after) changes.push(`${label}変更`);
  }

  if (oldData.projectStartDate !== newData.projectStartDate) {
    changes.push(`開始日変更`);
  }

  if (changes.length === 0) return "その他の設定変更";
  return changes.join(", ");
}

export const defaultGanttSettings = {
  viewMode: "wbs" as const,
  columns: defaultGanttColumns,
  collapsedTasks: [] as string[],
  selectedResources: [] as string[],
};

let saveTimeout: NodeJS.Timeout | null = null;
// 待機中の保存が「どのプロジェクトを、どの保存先へ」書くつもりだったかを覚えておく。
// 発火時の get() を無条件に信じると、切り替え後の状態を切り替え前のIDへ書きうる。
let pendingSaveContext: { projectId: string; adapter: PersistenceAdapter } | null = null;

// 保存を直列化する。フラッシュとデバウンスが重なると、古い内容が新しい内容を
// 上書きして巻き戻る。
let saveQueue: Promise<void> = Promise.resolve();

const collaborativePayloads = new Map<string, Record<string, unknown>>();
const collaborativeRevisions = new Map<string, RevisionVector>();
const collaborativeGenerations = new Map<string, number>();

const nextDeviceSequence = (deviceId: string): number => {
  if (typeof window === "undefined") return Date.now();
  const key = `ccpm_device_sequence_${deviceId}`;
  const next = Number(localStorage.getItem(key) || "0") + 1;
  localStorage.setItem(key, String(next));
  return next;
};

function enqueueSave(operation: () => Promise<void>): Promise<void> {
  const queued = saveQueue.catch(() => undefined).then(operation);
  saveQueue = queued.catch(() => undefined);
  return queued;
}

async function performSave(
  projectId: string,
  adapter: PersistenceAdapter,
): Promise<void> {
  const {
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
    versions,
    currentUserId,
    globalUsers,
  } = useStore.getState();

  try {
    if (useStore.getState().currentProjectId === projectId) {
      useStore.setState({ saveState: "saving" });
    }
    const payload = buildProjectPayload({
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

    let newVersions = [...versions];
    const lastVersion = newVersions[newVersions.length - 1];
    const oldData = lastVersion ? lastVersion.data : null;

    const diffMessage = generateDiffMessage(oldData, payload);

    // Only push version if there is a real change or if it's the very first save
    if (diffMessage !== "その他の設定変更" || !oldData) {
      newVersions.push({
        id: uuidv4(),
        timestamp: new Date().toISOString(),
        author:
          globalUsers.find((user) => user.id === currentUserId)?.name ||
          "Local User",
        message: diffMessage,
        data: payload,
      });

      // ピン留めを除き、履歴を最新50件に保つ
      newVersions = pruneVersions(newVersions);
    }

    const nextPayload = { ...payload, versions: newVersions };
    await commitProjectChange({
      adapter,
      outbox: operationOutbox,
      context: {
        actorId: currentUserId || "local-user",
        deviceId: useStore.getState().deviceId,
        nextSequence: () => nextDeviceSequence(useStore.getState().deviceId),
        revision: collaborativeRevisions.get(projectId) ?? {},
        projectId,
        generation: collaborativeGenerations.get(projectId) ?? 0,
      },
      projectName: useStore.getState().currentProjectName || "Default Project",
      before: collaborativePayloads.get(projectId) ?? {},
      after: nextPayload,
    });
    collaborativePayloads.set(projectId, structuredClone(nextPayload));
    if (useStore.getState().currentProjectId === projectId) {
      useStore.setState({
        versions: newVersions,
        saveState: "saved",
        saveFailure: null,
      });
    }
  } catch (e) {
    console.error("Failed to save", e);
    // 保存できていないことは黙って捨てず、解決するまで画面に残す
    if (useStore.getState().currentProjectId === projectId) {
      useStore.setState({
        saveState: "failed",
        saveFailure: {
          message: describeError(e),
          occurredAt: new Date().toISOString(),
        },
      });
    }
    throw e;
  }
}

function capturePendingSave(): {
  projectId: string;
  adapter: PersistenceAdapter;
} | null {
  const projectId = useStore.getState().currentProjectId;
  if (!projectId) return null;
  return { projectId, adapter: storageManager.getAdapter() };
}

function cancelPendingSave(): void {
  if (saveTimeout) clearTimeout(saveTimeout);
  saveTimeout = null;
  pendingSaveContext = null;
}

// 自動記録・表示設定は巻き戻さない。保存payloadへ履歴を追加しない。
const undoKeys = [
  "tasks", "resources", "dailyLogs", "taskStatusLogs", "dailyScrumRecords", "countermeasures", "nonTaskLogs",
  "bufferConfig", "projectStartDate", "workingHoursPerDay",
] as const;
type UndoSnapshot = Pick<State, typeof undoKeys[number]> & {
  feverHistory: State["feverHistory"];
  importHistoryRevision: number;
};
let importHistoryRevision = 0;
const undoHistory = new UndoHistory<UndoSnapshot>();
let undoSuppressionDepth = 0;
let pendingUndoSnapshot: UndoSnapshot | null = null;
let undoGroupKeyProvider: (() => object | null) | null = null;
let lastUndoGroupKey: object | null = null;

export function endUndoGroup(): void {
  lastUndoGroupKey = null;
}

export function setUndoGroupKeyProvider(provider: (() => object | null) | null): void {
  undoGroupKeyProvider = provider;
  endUndoGroup();
}

function pickUndoSnapshot(state: State): UndoSnapshot {
  return {
    feverHistory: state.feverHistory, importHistoryRevision,
    tasks: state.tasks, resources: state.resources, dailyLogs: state.dailyLogs,
    taskStatusLogs: state.taskStatusLogs, dailyScrumRecords: state.dailyScrumRecords,
    countermeasures: state.countermeasures, nonTaskLogs: state.nonTaskLogs, bufferConfig: state.bufferConfig, projectStartDate: state.projectStartDate,
    workingHoursPerDay: state.workingHoursPerDay,
  };
}

function updateUndoAvailability(): void {
  useStore.setState({ canUndo: undoHistory.canUndo, canRedo: undoHistory.canRedo });
}

function clearUndoHistory(): void {
  // 予約済みmicrotaskも無効化し、別プロジェクトの履歴を残さない。
  pendingUndoSnapshot = null;
  undoHistory.clear();
  endUndoGroup();
  updateUndoAvailability();
}

function flushUndoSnapshot(): void {
  if (!pendingUndoSnapshot) return;
  if (!sameUndoSnapshot(pendingUndoSnapshot, pickUndoSnapshot(useStore.getState()))) {
    const key = undoGroupKeyProvider?.() ?? null;
    if (key === null || key !== lastUndoGroupKey) {
      undoHistory.push(pendingUndoSnapshot);
    }
    lastUndoGroupKey = key;
  }
  pendingUndoSnapshot = null;
  updateUndoAvailability();
}

function withoutUndoRecording<T>(action: () => T): T {
  undoSuppressionDepth += 1;
  try {
    return action();
  } finally {
    undoSuppressionDepth -= 1;
  }
}

async function withoutProjectUndo<T>(action: () => Promise<T>): Promise<T> {
  clearUndoHistory();
  undoSuppressionDepth += 1;
  try {
    return await action();
  } finally {
    undoSuppressionDepth -= 1;
    clearUndoHistory();
  }
}

// remote取り込みは参照を作り直すので、Dateも考慮して実データを比較する。
function sameUndoValue(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true;
  if (left instanceof Date || right instanceof Date) {
    return left instanceof Date && right instanceof Date &&
      Object.is(left.getTime(), right.getTime());
  }
  if (!left || !right || typeof left !== "object" || typeof right !== "object") return false;
  if (Array.isArray(left) !== Array.isArray(right)) return false;
  const a = left as Record<string, unknown>;
  const b = right as Record<string, unknown>;
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...keys].every(key => sameUndoValue(a[key], b[key]));
}

// 展開状態は表示設定なので、タスクの編集内容の比較からだけ除く。
function sameUndoSnapshot(left: UndoSnapshot, right: UndoSnapshot): boolean {
  const normalize = (snapshot: UndoSnapshot): UndoSnapshot => ({
    ...snapshot,
    tasks: snapshot.tasks.map(task => {
      const data = { ...task };
      delete data.isExpanded;
      return data;
    }),
  });
  const a = normalize(left), b = normalize(right);
  return sameUndoValue({ ...a, feverHistory: undefined, importHistoryRevision: undefined },
    { ...b, feverHistory: undefined, importHistoryRevision: undefined });
}

function restoreUndoSnapshot(snapshot: UndoSnapshot): void {
  const current = useStore.getState();
  const currentTasks = new Map(current.tasks.map(task => [task.id, task]));
  const restoredState = { ...current, ...snapshot };
  const { importHistoryRevision: restoredRevision, feverHistory: importedHistory, ...restoredSnapshot } = snapshot;
  const restoringImport = importHistoryRevision !== restoredRevision;
  let feverHistory = restoringImport ? importedHistory : current.feverHistory;
  importHistoryRevision = restoredRevision;
  for (const task of snapshot.tasks) {
    const previous = currentTasks.get(task.id);
    if (!restoringImport && previous && previous.actualEndDate !== task.actualEndDate) {
      feverHistory = reviseActualEndHistory(current, { ...restoredState, feverHistory }, previous, task);
    }
  }
  withoutUndoRecording(() => useStore.setState(state => finalizeQuantityUpdate(state, {
    ...restoredSnapshot,
    feverHistory,
    tasks: synchronizeQuantityDone(snapshot.tasks.map(task => {
      const currentTask = currentTasks.get(task.id);
      if (!currentTask) return task;
      const restored = { ...task };
      if (Object.hasOwn(currentTask, "isExpanded")) {
        restored.isExpanded = currentTask.isExpanded;
      } else {
        delete restored.isExpanded;
      }
      return restored;
    }), snapshot.taskStatusLogs),
    undoRevision: current.undoRevision + 1,
  }, { restore: true, replay: true })));
}

function withoutRemoteUndo(action: () => void): void {
  const before = pickUndoSnapshot(useStore.getState());
  try {
    withoutUndoRecording(action);
  } finally {
    if (!sameUndoSnapshot(before, pickUndoSnapshot(useStore.getState()))) clearUndoHistory();
  }
}

interface QuantityUpdateIntent {
  taskId?: string;
  status?: TaskStatus;
  date?: string;
  historical?: boolean;
  restore?: boolean;
  replay?: boolean;
  remainingSpecified?: boolean;
  actualDatesOnly?: boolean;
  importedActualTaskIds?: ReadonlySet<string>;
}

/** 件数を持つ末端の状態を確定する唯一の入口。完了・再開は明示した status だけで決める。 */
function finalizeQuantityUpdate(state: State, changes: Partial<State>, intent: QuantityUpdateIntent = {}): Partial<State> {
  if (intent.actualDatesOnly) return changes;
  if (!("tasks" in changes) && !("taskStatusLogs" in changes) && !("dailyLogs" in changes)) return changes;
  let tasks = changes.tasks ?? state.tasks;
  let logs = changes.taskStatusLogs ?? state.taskStatusLogs;
  const dailyLogs = changes.dailyLogs ?? state.dailyLogs;
  const parentIds = new Set(tasks.map(task => task.parentId));
  const restoring = intent.restore === true;
  const changedLogTasks = new Set<string>();
  if (!restoring && dailyLogs !== state.dailyLogs) {
    const before = new Map(state.dailyLogs.map(log => [log.id, log]));
    const after = new Map(dailyLogs.map(log => [log.id, log]));
    for (const id of new Set([...before.keys(), ...after.keys()])) {
      if (JSON.stringify(before.get(id)) === JSON.stringify(after.get(id))) continue;
      const previous = before.get(id), next = after.get(id);
      if (previous) changedLogTasks.add(previous.taskId);
      if (next) changedLogTasks.add(next.taskId);
    }
    // deleteDailyLog は従来タスクを更新しない。件数管理中だけ他の実績経路と揃える。
    tasks = tasks.map(task => task.quantityTotal !== undefined && !parentIds.has(task.id) && changedLogTasks.has(task.id)
      ? { ...task, actualDuration: sumWorkHours(dailyLogs.filter(log => log.taskId === task.id)) } : task);
  }
  tasks = synchronizeQuantityDone(tasks, logs);
  // 読み込み・同期・版の復元・Undoは、保存された値をそのまま再生する。
  // 導き直すと、開くだけで明示的な開始・保留・手で直した値とその記録が失われる。
  if (restoring) return { ...changes, tasks };
  const previousTasks = new Map(state.tasks.map(task => [task.id, task]));
  tasks = tasks.map(task => {
    if (task.quantityTotal === undefined || parentIds.has(task.id) || intent.importedActualTaskIds?.has(task.id)) return task;
    const previous = previousTasks.get(task.id);
    const explicitStatus = intent.taskId === task.id ? intent.status : undefined;
    const historical = intent.taskId === task.id && intent.historical === true;
    const completed = explicitStatus !== undefined ? explicitStatus === "done" : previous?.status === "done";
    const actualChanged = previous?.actualDuration !== task.actualDuration || changedLogTasks.has(task.id);
    const totalChanged = previous?.quantityTotal !== undefined && previous.quantityTotal !== task.quantityTotal;
    const durationChanged = previous?.duration !== task.duration;
    const quantityChanged = previous?.quantityDone !== task.quantityDone;
    const resumed = previous?.status === "done" && explicitStatus !== undefined && explicitStatus !== "done";
    const overrideCleared = previous?.remainingOverridden === true && task.remainingOverridden !== true;
    const derive = !completed && !historical && !intent.replay && task.remainingOverridden !== true
      && (actualChanged || totalChanged || durationChanged || quantityChanged || resumed || overrideCleared);
    const retainRemaining = explicitStatus === undefined
      && !(intent.taskId === task.id && intent.remainingSpecified === true)
      && previous?.remainingOverridden === true && task.remainingOverridden === true
      && previous.remainingDuration !== undefined;
    let next: Task = task;
    if (completed) next = { ...task, status: "done", progress: 100, remainingDuration: 0 };
    else {
      const derived = derive ? deriveQuantityStatus(task.quantityDone ?? 0, task.quantityTotal, task.actualDuration ?? 0, task.duration) : null;
      const remaining = retainRemaining ? previous.remainingDuration! : derived?.remainingDuration ?? task.remainingDuration ?? task.duration;
      // 設定変更では手動値と進捗を保持し、実績変更時だけ保持した残りで進捗を同期する。
      const retainedProgress = retainRemaining && previous.actualDuration !== task.actualDuration
        ? Math.round((task.actualDuration ?? 0) / ((task.actualDuration ?? 0) + remaining) * 100) : previous?.progress;
      const progress = remaining <= 0 ? 99 : Math.min(99, Math.max(0,
        retainRemaining ? retainedProgress! : derived?.progress ?? task.progress));
      // 自動で起きてよい状態の変化は 未着手→進行中 だけ。保留・進行中は明示的な操作でしか変えない。
      const status = explicitStatus === "on_hold" || task.status === "on_hold"
        || explicitStatus === undefined && previous?.status === "on_hold" ? "on_hold"
        : explicitStatus === "in_progress" || explicitStatus === undefined && previous?.status === "in_progress" ? "in_progress"
        : derive || remaining <= 0 || task.status === "done" ? progress > 0 ? "in_progress" : "todo" : task.status;
      next = { ...task, progress, remainingDuration: Math.max(0.01, remaining), status };
    }
    // 先行する連動計算を取り消しただけなら、状態ログへの追加・過去ログの更新は不要。
    const metricsBefore = retainRemaining ? previous : task;
    const metricsChanged = next.progress !== metricsBefore.progress || next.remainingDuration !== metricsBefore.remainingDuration || next.status !== metricsBefore.status;
    const datedInput = intent.taskId === task.id && intent.date !== undefined;
    if (!historical && (derive || metricsChanged || datedInput)) {
      const latest = logs.filter(log => log.taskId === task.id).sort((a, b) => b.date.localeCompare(a.date))[0];
      const actualDate = dailyLogs.filter(log => log.taskId === task.id).map(log => log.date).sort().at(-1);
      // 実績更新は従来の日付を使い、日付指定のない設定変更は今日に記録する。
      const date = datedInput ? intent.date! : changedLogTasks.has(task.id) || !derive
        ? [latest?.date, actualDate].filter((value): value is string => value !== undefined).sort().at(-1) ?? toLocalDateStr(new Date())
        : toLocalDateStr(new Date());
      const current = logs.find(log => log.taskId === task.id && log.date === date);
      const metrics = { progress: next.progress, remainingDuration: next.remainingDuration! };
      if (current) logs = logs.map(log => log === current ? { ...log, ...metrics } : log);
      else logs = [...logs, { id: uuidv4(), taskId: task.id, date, ...metrics }];
    }
    return next;
  });
  tasks = tasks.map(task => clearReopenedActualEnd(previousTasks.get(task.id), task));
  return { ...changes, tasks, ...(logs !== state.taskStatusLogs ? { taskStatusLogs: logs } : {}) };
}

/** 指定日の葉タスクのEV合計。計画値とスナップショットの他の指標は扱わない。 */
function getHistoricalEv(state: Pick<State, "tasks" | "dailyLogs" | "taskStatusLogs">, dateStr: string): number {
  return state.tasks.reduce((ev, task) => {
    if (state.tasks.some(item => item.parentId === task.id)
      || task.type === "project_buffer" || task.type === "feeding_buffer") return ev;
    return ev + task.duration * (getHistoricalTaskMetrics(task, dateStr, state.tasks, state.dailyLogs, state.taskStatusLogs).progress / 100);
  }, 0);
}

function createFeverHistoryIndex(state: State) {
  const daily = new Map<string, DailyLog[]>();
  const status = new Map<string, TaskStatusLog[]>();
  for (const log of state.dailyLogs) {
    const logs = daily.get(log.taskId) ?? [];
    logs.push(log);
    daily.set(log.taskId, logs);
  }
  for (const log of state.taskStatusLogs) {
    const logs = status.get(log.taskId) ?? [];
    logs.push(log);
    status.set(log.taskId, logs);
  }
  const parents = new Set(state.tasks.map(task => task.parentId));
  return { daily, status, leaves: state.tasks.filter(task => !parents.has(task.id)) };
}

/** 状態とローカル日付から計算する。記録・保存は呼び出し側でまとめる。 */
function calculateFeverSnapshot(state: State, dateStr: string, index?: ReturnType<typeof createFeverHistoryIndex>): State["feverHistory"][number] {
  const targetDateObj = parseLocalDate(dateStr);
  const leafTasks = index?.leaves ?? state.tasks.filter(
    (t) => !state.tasks.some((p) => p.parentId === t.id),
  );
  const { ccProgress, bufferConsumption } = getFeverMetricsAtDateIndexed({
    tasks: state.tasks, resources: state.resources, bufferConfig: state.bufferConfig,
    workingHoursPerDay: state.workingHoursPerDay, projectStartDate: state.projectStartDate,
  }, state.dailyLogs, state.taskStatusLogs, dateStr, index);

  // EVM metrics
  const ev = index ? leafTasks.reduce((sum, task) => task.type === "project_buffer" || task.type === "feeding_buffer" ? sum
    : sum + task.duration * (getHistoricalTaskMetrics(task, dateStr, [], index.daily.get(task.id) ?? [], index.status.get(task.id) ?? []).progress / 100), 0) : getHistoricalEv(state, dateStr);
  let ac = 0;
  let pv = 0;

  const projectStartDate = state.projectStartDate;

  leafTasks.forEach((t) => {
    if (t.type !== "project_buffer" && t.type !== "feeding_buffer") {
      ac += (index ? index.daily.get(t.id) ?? [] : state.dailyLogs).filter(l => l.taskId === t.id && l.date <= dateStr)
        .reduce((sum, l) => sum + l.hours, 0); // Use the sum of actual past timesheet hours

      const targetDateMs = targetDateObj.getTime() + 24 * 60 * 60 * 1000;
      const baseStart = t.baselineEarlyStart || t.earlyStart;
      const baseFinish = t.baselineEarlyFinish || t.earlyFinish;
      const startMs = baseStart
        ? baseStart.getTime()
        : projectStartDate.getTime();
      const endMs = baseFinish ? baseFinish.getTime() : startMs;

      if (targetDateMs >= endMs) {
        pv += t.duration;
      } else if (targetDateMs > startMs && endMs > startMs) {
        const workingDiff = getWorkingHoursDiff(startMs, targetDateMs);
        const totalWorking = getWorkingHoursDiff(startMs, endMs);
        if (totalWorking > 0) {
          pv +=
            t.duration * Math.min(1, Math.max(0, workingDiff / totalWorking));
        } else {
          pv += t.duration * ((targetDateMs - startMs) / (endMs - startMs));
        }
      }
    }
  });

  return { date: dateStr, ccProgress, bufferConsumption, pv, ev, ac };
}

/** 終了日の移動で完了扱いが変わる既存の日だけ、EVを更新する。 */
function reviseActualEndHistory(before: State, after: State, previous: Task, next: Task): State["feverHistory"] {
  const beforeEnd = getActualDates(previous, before.tasks, before.dailyLogs, before.taskStatusLogs).endDate;
  const afterEnd = getActualDates(next, after.tasks, after.dailyLogs, after.taskStatusLogs).endDate;
  if (!beforeEnd || !afterEnd || beforeEnd === afterEnd) return after.feverHistory;
  const from = beforeEnd < afterEnd ? beforeEnd : afterEnd;
  const until = beforeEnd > afterEnd ? beforeEnd : afterEnd;
  return after.feverHistory.map(snapshot => snapshot.date >= from && snapshot.date < until
    ? { ...snapshot, ev: getHistoricalEv(after, snapshot.date) } : snapshot);
}

export const useStore = create<State>((rawSet, get): State => {
  const set = (partial: Partial<State> | ((state: State) => Partial<State>), intent?: QuantityUpdateIntent) => rawSet(state =>
    finalizeQuantityUpdate(state, typeof partial === "function" ? partial(state) : partial, intent));
  return ({
  canUndo: false,
  canRedo: false,
  undoRevision: 0,
  undo: () => {
    if (undoSuppressionDepth > 0) return;
    flushUndoSnapshot();
    endUndoGroup();
    const snapshot = undoHistory.undo(pickUndoSnapshot(get()));
    if (!snapshot) return;
    restoreUndoSnapshot(snapshot);
    updateUndoAvailability();
    get().saveData();
    notify({ tone: "info", message: "元に戻しました" });
  },
  redo: () => {
    if (undoSuppressionDepth > 0) return;
    flushUndoSnapshot();
    endUndoGroup();
    const snapshot = undoHistory.redo(pickUndoSnapshot(get()));
    if (!snapshot) return;
    restoreUndoSnapshot(snapshot);
    updateUndoAvailability();
    get().saveData();
    notify({ tone: "info", message: "やり直しました" });
  },
  globalUsers: [],
  projects: [],
  currentProjectId: null,
  currentProjectName: null,

  tasks: [],
  resources: [],
  dailyLogs: [],
  taskStatusLogs: [],
  dailyScrumRecords: {},
  countermeasures: [],
  nonTaskLogs: [],
  feverHistory: [],
  feverZones: {
    startRed: 10,
    startYellow: 5,
    endRed: 80,
    endYellow: 60,
  },
  versions: [],
  currentUserId:
    typeof window !== "undefined"
      ? localStorage.getItem("ccpm_current_user_id") || ""
      : "",
  deviceId:
    typeof window !== "undefined" ? getOrCreateDeviceId(localStorage) : "",
  isLoading: true,
  activeView: "dashboard",
  conflicts: [],
  syncStatus: "idle",
  saveState: "idle",
  saveFailure: null,
  editingFieldKeys: [],
  deferredRemoteOperations: [],
  collaborationGeneration: 0,
  staleOutboxOperations: [],
  setStaleOutboxOperations: (staleOutboxOperations) => set({ staleOutboxOperations }),
  setCollaborationGeneration: (projectId, generation) => {
    collaborativeGenerations.set(projectId, generation);
    if (projectId === get().currentProjectId) set({ collaborationGeneration: generation });
  },
  discardStaleOutbox: async () => {
    const projectId = get().currentProjectId;
    if (!projectId) return 0;
    const generations = Array.from(
      new Set(get().staleOutboxOperations.map((operation) => operation.generation ?? 0)),
    );
    let discarded = 0;
    for (const generation of generations) {
      discarded += await operationOutbox.discardGeneration(
        { kind: "project", projectId },
        generation,
      );
    }
    set({ staleOutboxOperations: [] });
    return discarded;
  },
  setSyncStatus: (syncStatus) => set({ syncStatus }),
  setConflicts: (conflicts) => set({ conflicts }),
  resolveConflict: async (conflictId, operationId) => {
    const conflict = get().conflicts.find((item) => item.conflictId === conflictId);
    if (!conflict || !conflict.operationIds.includes(operationId)) return;
    const projectId = get().currentProjectId;
    if (!projectId) return;
    const resolution = createConflictResolutionOperation({
      conflict,
      selectedOperationId: operationId,
      context: {
        actorId: get().currentUserId || "local-user",
        deviceId: get().deviceId,
        nextSequence: () => nextDeviceSequence(get().deviceId),
        revision: collaborativeRevisions.get(projectId) ?? {},
        projectId,
      },
    });
    await operationOutbox.enqueue(resolution);
    set({ conflicts: get().conflicts.filter((item) => item.conflictId !== conflictId) });
  },
  beginSharedEditing: (entityType, entityId, field) => {
    const key = editingFieldKey(entityType, entityId, field);
    if (!get().editingFieldKeys.includes(key)) {
      set({ editingFieldKeys: [...get().editingFieldKeys, key] });
    }
  },
  endSharedEditing: (entityType, entityId, field) => {
    const key = editingFieldKey(entityType, entityId, field);
    const editingFieldKeys = get().editingFieldKeys.filter((item) => item !== key);
    const pending = get().deferredRemoteOperations;
    set({ editingFieldKeys, deferredRemoteOperations: [] });
    if (pending.length > 0) get().applyRemoteOperations(pending);
  },
  applyRemoteOperations: (operations) => withoutRemoteUndo(() => {
    const guarded = partitionRemoteOperations(
      [...get().deferredRemoteOperations, ...operations],
      new Set(get().editingFieldKeys),
    );
    set({ deferredRemoteOperations: guarded.deferred });
    operations = guarded.immediate;
    const projectId = get().currentProjectId;
    if (operations.length === 0) return;
    const workspaceOperations = operations.filter(
      (operation) => operation.scope.kind === "workspace",
    );
    if (workspaceOperations.length > 0) {
      const workspaceResult = applyWorkspaceOperations(
        { projects: get().projects, globalUsers: get().globalUsers },
        workspaceOperations,
      );
      set({
        projects: workspaceResult.data.projects as ProjectInfo[],
        globalUsers: workspaceResult.data.globalUsers as GlobalUser[],
        conflicts: [...get().conflicts, ...workspaceResult.conflicts],
      });
      collaborativeRevisions.set("workspace", workspaceResult.revision);
    }
    if (!projectId) return;
    const projectOperations = operations.filter(
      (operation) =>
        operation.scope.kind === "project" &&
        operation.scope.projectId === projectId,
    );
    if (projectOperations.length === 0) return;
    const currentPayload = collaborativePayloads.get(projectId) ?? buildProjectPayload(get());
    const result = applyProjectOperations(currentPayload, projectOperations);
    collaborativePayloads.set(projectId, result.data);
    collaborativeRevisions.set(projectId, result.revision);
    const data = result.data;
    const tasks = Array.isArray(data.tasks)
      ? (data.tasks as Task[]).map((task) => ({
          ...task,
          resourcePredecessors: task.resourcePredecessors ?? [],
          startDate: task.startDate ? new Date(task.startDate) : undefined,
          endDate: task.endDate ? new Date(task.endDate) : undefined,
          manualStartDate: task.manualStartDate ? new Date(task.manualStartDate) : undefined,
          manualEndDate: task.manualEndDate ? new Date(task.manualEndDate) : undefined,
        }))
      : get().tasks;
    const projectStartDate = data.projectStartDate
      ? new Date(String(data.projectStartDate))
      : get().projectStartDate;
    const remoteVersion = {
      id: `sync-${projectOperations.map((operation) => operation.operationId).sort().join("-")}`,
      timestamp: projectOperations
        .map((operation) => operation.createdAt)
        .sort()
        .at(-1) ?? new Date().toISOString(),
      author: "共同編集",
      message: `共同編集の変更(${projectOperations.length})`,
      data,
      operationIds: projectOperations.map((operation) => operation.operationId),
      revision: result.revision,
    };
    const versions = appendCollaborativeVersion(
      get().versions.map((version) => ({
        ...version,
        operationIds: version.operationIds ?? [],
        revision: version.revision ?? {},
      })),
      remoteVersion,
    );
    set({
      tasks,
      resources: (data.resources as Resource[]) ?? get().resources,
      dailyLogs: (data.dailyLogs as DailyLog[]) ?? get().dailyLogs,
      taskStatusLogs: (data.taskStatusLogs as TaskStatusLog[]) ?? get().taskStatusLogs,
      dailyScrumRecords:
        (data.dailyScrumRecords as Record<string, DailyScrumRecord>) ??
        get().dailyScrumRecords,
      countermeasures: (data.countermeasures as Countermeasure[]) ?? get().countermeasures,
      nonTaskLogs: (data.nonTaskLogs as NonTaskLog[]) ?? get().nonTaskLogs,
      feverHistory: (data.feverHistory as State["feverHistory"]) ?? get().feverHistory,
      feverZones: (data.feverZones as State["feverZones"]) ?? get().feverZones,
      bufferConfig: (data.bufferConfig as State["bufferConfig"]) ?? get().bufferConfig,
      workingHoursPerDay:
        (data.workingHoursPerDay as number) ?? get().workingHoursPerDay,
      projectStartDate,
      conflicts: result.conflicts,
      versions,
    }, { restore: true });
    get().recalculateSchedule(projectStartDate);
  }),
  ganttSettings: {
    viewMode: "wbs",
    columns: defaultGanttColumns,
    collapsedTasks: [],
    selectedResources: [],
  },
  projectStartDate: new Date(new Date().setHours(0, 0, 0, 0)),
  workingHoursPerDay: 6,
  bufferConfig: {
    type: "ratio",
    ratio: 50,
    hours: 80, // Default some hours
    endDate: null,
    feedingBufferRatio: 50,
    feedingBufferMode: "task",
  },
  storageProviderId: "local",
  storageConnectedPath: null,
  storageNeedsReconnect: false,

  restoreStorageProvider: () => withoutProjectUndo(async () => {
    const preferredProvider =
      typeof window !== "undefined"
        ? localStorage.getItem("ccpm_storage_provider") || "local"
        : "local";
    if (preferredProvider === "file") {
      set({ isLoading: true, storageProviderId: "file" });
      const restored = await storageManager.restoreAdapter("file");
      if (!restored) {
        set({
          isLoading: false,
          storageConnectedPath: null,
          storageNeedsReconnect: true,
        });
        return;
      }
    }
    set({ storageNeedsReconnect: false });
    await get().loadWorkspace();
  }),

  switchStorageProvider: (id: string, isNew?: boolean) => withoutProjectUndo(async () => {
    try {
      await get().saveDataNow();
    } catch {
      notify({
        tone: "error",
        message: "保存できていない変更があるため、操作を中止しました。",
        detail: "保存が成功してからもう一度お試しください。",
      });
      return;
    }

    try {
      await storageManager.setAdapter(id);
      set({ isLoading: true });
      set({
        storageProviderId: storageManager.getActiveAdapterId(),
        storageConnectedPath: storageManager.getAdapter().getConnectedPath?.() || null,
        storageNeedsReconnect: false,
      });
      if (typeof window !== "undefined") {
        localStorage.setItem("ccpm_storage_provider", id);
      }
      await get().loadWorkspace();
    } catch (e: any) {
      console.error("ストレージ変更に失敗しました", e);
      notify({
        tone: "error",
        message: "保存先を変更できませんでした。",
        detail: describeError(e),
      });
      // Revert select display
      set({
        storageProviderId: storageManager.getActiveAdapterId(),
        storageConnectedPath: storageManager.getAdapter().getConnectedPath?.() || null
      });
    } finally {
      set({ isLoading: false });
    }
  }),

  loadWorkspace: () => withoutProjectUndo(async () => {
    set({ isLoading: true });
    try {
      const adapter = storageManager.getAdapter();
      const [projects, globalUsers] = await Promise.all([
        adapter.listProjects(),
        adapter.loadGlobalUsers()
      ]);
      set({
        projects,
        globalUsers,
        storageProviderId: storageManager.getActiveAdapterId(),
        storageConnectedPath: adapter.getConnectedPath?.() || null
      });

      const currentId = get().currentProjectId;
      if (projects.length > 0) {
        // If we have a current project, and it still exists, keep it. Otherwise select the first one.
        const projectToLoad = projects.find(p => p.id === currentId) || projects[0];
        await get().switchProject(projectToLoad.id);
      } else {
        // No projects, create a default one
        await get().createProject("新しいプロジェクト");
      }
    } catch (e) {
      console.error("Failed to load workspace", e);
    } finally {
      set({ isLoading: false });
    }
  }),

  createProject: (name: string) => withoutProjectUndo(async () => {
    try {
      await get().saveDataNow();
    } catch {
      notify({
        tone: "error",
        message: "保存できていない変更があるため、操作を中止しました。",
        detail: "保存が成功してからもう一度お試しください。",
      });
      return;
    }

    set({ isLoading: true });
    const id = uuidv4();
    const adapter = storageManager.getAdapter();

    // Default project state
    const data = {
      tasks: [],
      resources: [],
      dailyLogs: [],
      taskStatusLogs: [],
      dailyScrumRecords: {},
      countermeasures: [],
      nonTaskLogs: [],
      feverHistory: [],
      feverZones: {
        startRed: 10,
        startYellow: 5,
        endRed: 80,
        endYellow: 60,
      },
      bufferConfig: {
        type: "ratio",
        ratio: 50,
        hours: 80,
        endDate: null,
        feedingBufferRatio: 50,
        feedingBufferMode: "task",
      },
      projectStartDate: new Date().toISOString(),
      workingHoursPerDay: 6,
      ganttSettings: defaultGanttSettings,
      versions: [],
    };

    await adapter.saveProject(id, name, data);
    await commitWorkspaceChange({
      adapter,
      outbox: operationOutbox,
      actorId: get().currentUserId || "local-user",
      deviceId: get().deviceId,
      deviceSequence: nextDeviceSequence(get().deviceId),
      revision: collaborativeRevisions.get("workspace") ?? {},
      entityType: "project",
      entityId: id,
      action: "create",
      changes: { name },
    });

    const projects = await adapter.listProjects();
    set({ projects });
    await get().switchProject(id);
  }),

  restoreBackup: (backup) => withoutProjectUndo(async () => {
    try {
      await get().saveDataNow();
    } catch {
      throw new Error(
        "保存できていない変更があるため、復元を中止しました。保存が成功してからもう一度お試しください。",
      );
    }

    set({ isLoading: true });

    try {
      const adapter = storageManager.getAdapter();
      const existingGlobalUserIds = new Set(
        get().globalUsers.map((user) => user.id),
      );
      const restoredGlobalUsers = backup.globalUsers.filter((user) => {
        if (existingGlobalUserIds.has(user.id)) return false;
        existingGlobalUserIds.add(user.id);
        return true;
      });

      if (restoredGlobalUsers.length > 0) {
        const globalUsers = [...get().globalUsers, ...restoredGlobalUsers];
        set({ globalUsers });
        await adapter.saveGlobalUsers(globalUsers);

        for (const user of restoredGlobalUsers) {
          await commitWorkspaceChange({
            adapter,
            outbox: operationOutbox,
            actorId: get().currentUserId || user.id,
            deviceId: get().deviceId,
            deviceSequence: nextDeviceSequence(get().deviceId),
            revision: collaborativeRevisions.get("workspace") ?? {},
            entityType: "globalUser",
            entityId: user.id,
            action: "create",
            changes: { ...user },
          });
        }
      }

      let lastProjectId: string | null = null;
      let lastProjectName = "";

      for (const entry of backup.projects) {
        const id = uuidv4();
        const name = buildRestoredProjectName(entry.name, new Date());
        await adapter.saveProject(id, name, entry.data);
        await commitWorkspaceChange({
          adapter,
          outbox: operationOutbox,
          actorId: get().currentUserId || "local-user",
          deviceId: get().deviceId,
          deviceSequence: nextDeviceSequence(get().deviceId),
          revision: collaborativeRevisions.get("workspace") ?? {},
          entityType: "project",
          entityId: id,
          action: "create",
          changes: { name },
        });
        lastProjectId = id;
        lastProjectName = name;
      }

      const projects = await adapter.listProjects();
      set({ projects });

      if (lastProjectId) {
        await get().switchProject(lastProjectId);
      }

      return {
        restoredCount: backup.projects.length,
        lastProjectName,
      };
    } finally {
      set({ isLoading: false });
    }
  }),

  switchProject: (id: string) => withoutProjectUndo(async () => {
    try {
      await get().saveDataNow();
    } catch {
      notify({
        tone: "error",
        message: "保存できていない変更があるため、操作を中止しました。",
        detail: "保存が成功してからもう一度お試しください。",
      });
      return;
    }

    set({ isLoading: true });
    const adapter = storageManager.getAdapter();
    const data = await adapter.loadProject(id);
    const syncGeneration =
      isCollaborativeAdapter(adapter) && adapter.getSyncGeneration
        ? await adapter.getSyncGeneration(id)
        : 0;
    collaborativeGenerations.set(id, syncGeneration);
    set({ staleOutboxOperations: [] });
    const projects = await adapter.listProjects();
    const proj = projects.find(p => p.id === id);

    if (data && proj) {
      collaborativePayloads.set(id, structuredClone(data));
      // Re-hydrate dates like in fetchData
      const parsedTasks = (data.tasks || []).map((t: any) => ({
        ...t,
        resourcePredecessors: t.resourcePredecessors ?? [],
        startDate: t.startDate ? new Date(t.startDate) : undefined,
        endDate: t.endDate ? new Date(t.endDate) : undefined,
        earlyStart: t.earlyStart ? new Date(t.earlyStart) : undefined,
        earlyFinish: t.earlyFinish ? new Date(t.earlyFinish) : undefined,
        lateStart: t.lateStart ? new Date(t.lateStart) : undefined,
        lateFinish: t.lateFinish ? new Date(t.lateFinish) : undefined,
        manualStartDate: t.manualStartDate ? new Date(t.manualStartDate) : undefined,
        manualEndDate: t.manualEndDate ? new Date(t.manualEndDate) : undefined,
        baselineEarlyStart: t.baselineEarlyStart ? new Date(t.baselineEarlyStart) : undefined,
        baselineEarlyFinish: t.baselineEarlyFinish ? new Date(t.baselineEarlyFinish) : undefined,
        baselineEndOfFeedingBuffer: t.baselineEndOfFeedingBuffer ? new Date(t.baselineEndOfFeedingBuffer) : undefined,
      }));

      const parsedResources = (data.resources || []).map((resource: Resource) => {
        if (resource.globalUserId) return resource;
        const matchingUsers = get().globalUsers.filter(
          (user) => user.name === resource.name,
        );
        return matchingUsers.length === 1
          ? { ...resource, globalUserId: matchingUsers[0].id }
          : resource;
      });

      let parsedBufferConfig = {
        type: "ratio" as const,
        ratio: 50,
        hours: 80,
        endDate: null as Date | null,
        feedingBufferRatio: 50,
        feedingBufferMode: "task" as const,
      };
      if (data.bufferConfig) {
        parsedBufferConfig = {
          ...data.bufferConfig,
          feedingBufferRatio: data.bufferConfig.feedingBufferRatio || 50,
          feedingBufferMode: data.bufferConfig.feedingBufferMode || "task",
          endDate: data.bufferConfig.endDate ? new Date(data.bufferConfig.endDate) : null,
        };
      }

      let projectStartDate = new Date();
      if (data.projectStartDate) {
        projectStartDate = new Date(data.projectStartDate);
      } else {
        projectStartDate.setHours(0, 0, 0, 0);
      }

      set({
        currentProjectId: id,
        currentProjectName: proj.name,
        tasks: parsedTasks,
        resources: parsedResources,
        dailyLogs: data.dailyLogs || [],
        taskStatusLogs: data.taskStatusLogs || [],
        dailyScrumRecords: data.dailyScrumRecords || {},
        countermeasures: data.countermeasures || [],
        nonTaskLogs: data.nonTaskLogs || [],
        feverHistory: data.feverHistory || [],
        feverZones: data.feverZones || { startRed: 10, startYellow: 5, endRed: 80, endYellow: 60 },
        versions: data.versions || [],
        bufferConfig: parsedBufferConfig,
        ganttSettings: data.ganttSettings || defaultGanttSettings,
        projectStartDate,
        workingHoursPerDay: data.workingHoursPerDay || 6,
        isLoading: false,
        collaborationGeneration: syncGeneration,
      }, { restore: true });
      if (typeof window !== "undefined" && !get().currentUserId) {
        const legacyResourceId = localStorage.getItem("ccpm_current_user");
        const migratedUserId = parsedResources.find(
          (resource: Resource) => resource.id === legacyResourceId,
        )?.globalUserId;
        if (migratedUserId) {
          localStorage.setItem("ccpm_current_user_id", migratedUserId);
          set({ currentUserId: migratedUserId });
        }
      }
      get().recalculateSchedule(projectStartDate);
      get().loadUserPreferences();
    } else {
      set({ isLoading: false });
    }
  }),

  updateProjectName: async (id: string, name: string) => {
    const adapter = storageManager.getAdapter();
    const data = await adapter.loadProject(id);
    if (data) {
      await adapter.saveProject(id, name, data);
      await commitWorkspaceChange({
        adapter,
        outbox: operationOutbox,
        actorId: get().currentUserId || "local-user",
        deviceId: get().deviceId,
        deviceSequence: nextDeviceSequence(get().deviceId),
        revision: collaborativeRevisions.get("workspace") ?? {},
        entityType: "project",
        entityId: id,
        action: "update",
        changes: { name },
      });
      const projects = await adapter.listProjects();
      set({ projects });
      if (id === get().currentProjectId) {
        set({ currentProjectName: name });
      }
    }
  },

  deleteProject: (id: string) => withoutProjectUndo(async () => {
    if (pendingSaveContext?.projectId === id) {
      // 消すプロジェクト宛ての保存待ちは捨てる。書けば消したものが復活する。
      cancelPendingSave();
    }
    // 走り出している書き込みは待つ。待たずに消すと、進行中の書き込みが
    // 削除の後に完了してプロジェクトを書き戻す。
    // 別プロジェクト宛ての編集はここで保存される。失敗しても削除は続行する。
    try {
      await get().saveDataNow();
    } catch {
      // saveFailure が残る
    }

    const adapter = storageManager.getAdapter();
    await adapter.deleteProject(id);
    await commitWorkspaceChange({
      adapter,
      outbox: operationOutbox,
      actorId: get().currentUserId || "local-user",
      deviceId: get().deviceId,
      deviceSequence: nextDeviceSequence(get().deviceId),
      revision: collaborativeRevisions.get("workspace") ?? {},
      entityType: "project",
      entityId: id,
      action: "delete",
      changes: {},
    });
    const projects = await adapter.listProjects();
    set({ projects });
    if (get().currentProjectId === id) {
      if (projects.length > 0) {
        await get().switchProject(projects[0].id);
      } else {
        await get().createProject("新しいプロジェクト");
      }
    }
  }),

  addGlobalUser: async (user) => {
    const newUser = { id: uuidv4(), ...user } as GlobalUser;
    const globalUsers = [...get().globalUsers, newUser];
    set({ globalUsers });
    const adapter = storageManager.getAdapter();
    await adapter.saveGlobalUsers(globalUsers);
    await commitWorkspaceChange({
      adapter,
      outbox: operationOutbox,
      actorId: get().currentUserId || newUser.id,
      deviceId: get().deviceId,
      deviceSequence: nextDeviceSequence(get().deviceId),
      revision: collaborativeRevisions.get("workspace") ?? {},
      entityType: "globalUser",
      entityId: newUser.id,
      action: "create",
      changes: { ...newUser },
    });
    return newUser;
  },

  updateGlobalUser: async (id, updates) => {
    const globalUsers = get().globalUsers.map(u => u.id === id ? { ...u, ...updates } : u);
    set({ globalUsers });
    const adapter = storageManager.getAdapter();
    await adapter.saveGlobalUsers(globalUsers);
    await commitWorkspaceChange({
      adapter,
      outbox: operationOutbox,
      actorId: get().currentUserId || "local-user",
      deviceId: get().deviceId,
      deviceSequence: nextDeviceSequence(get().deviceId),
      revision: collaborativeRevisions.get("workspace") ?? {},
      entityType: "globalUser",
      entityId: id,
      action: "update",
      changes: { ...updates },
    });
  },

  deleteGlobalUser: async (id) => {
    const globalUsers = get().globalUsers.filter(u => u.id !== id);
    set({ globalUsers });
    const adapter = storageManager.getAdapter();
    await adapter.saveGlobalUsers(globalUsers);
    await commitWorkspaceChange({
      adapter,
      outbox: operationOutbox,
      actorId: get().currentUserId || "local-user",
      deviceId: get().deviceId,
      deviceSequence: nextDeviceSequence(get().deviceId),
      revision: collaborativeRevisions.get("workspace") ?? {},
      entityType: "globalUser",
      entityId: id,
      action: "delete",
      changes: {},
    });
  },


  setBufferConfig: (config) => {
    set((state) => ({ bufferConfig: { ...state.bufferConfig, ...config } }));
    get().recalculateSchedule(get().projectStartDate);
    get().saveData();
  },

  setFeverZones: (zones) => {
    set((state) => ({ feverZones: { ...state.feverZones, ...zones } }));
    get().saveData();
  },

  setWorkingHoursPerDay: (hours) => {
    set({ workingHoursPerDay: hours });
    get().recalculateSchedule(get().projectStartDate);
    get().saveData();
  },

  getProjectBufferHours: () =>
    calculateProjectBufferHours(
      get().tasks,
      get().bufferConfig,
      get().workingHoursPerDay,
      get().projectStartDate,
    ),

  setProjectStartDate: (date: Date) => {
    set({ projectStartDate: date });
    get().recalculateSchedule(date);
    get().saveData();
  },

  loadSampleData: () => withoutUndoRecording(() => {
    clearUndoHistory();
    const res1 = {
      id: uuidv4(),
      name: "プロジェクトマネージャー (PM)",
      capacity: 8,
      productivity: 1.0,
    };
    const res2 = {
      id: uuidv4(),
      name: "システム/要件エンジニア",
      capacity: 8,
      productivity: 1.0,
    };
    const res3 = {
      id: uuidv4(),
      name: "ソフトウェアアーキテクト",
      capacity: 6,
      productivity: 1.2,
    };
    const res4 = {
      id: uuidv4(),
      name: "組み込みソフトエンジニア",
      capacity: 8,
      productivity: 0.8,
    };
    const res5 = {
      id: uuidv4(),
      name: "テスト/QAエンジニア",
      capacity: 8,
      productivity: 1.0,
    };

    const g1 = {
      id: uuidv4(),
      name: "システム/ソフトウェア要件定義 (SWE.1)",
      duration: 0,
      status: "todo" as TaskStatus,
      type: "regular" as TaskType,
      predecessors: [],
      progress: 0,
      isExpanded: true,
    };
    const g2 = {
      id: uuidv4(),
      name: "アーキテクチャ/詳細設計 (SWE.2-3)",
      duration: 0,
      status: "todo" as TaskStatus,
      type: "regular" as TaskType,
      predecessors: [],
      progress: 0,
      isExpanded: true,
    };
    const g3 = {
      id: uuidv4(),
      name: "実装・単体テスト (SWE.4)",
      duration: 0,
      status: "todo" as TaskStatus,
      type: "regular" as TaskType,
      predecessors: [],
      progress: 0,
      isExpanded: true,
    };
    const g4 = {
      id: uuidv4(),
      name: "ソフトウェア結合テスト (SWE.5)",
      duration: 0,
      status: "todo" as TaskStatus,
      type: "regular" as TaskType,
      predecessors: [],
      progress: 0,
      isExpanded: true,
    };
    const g5 = {
      id: uuidv4(),
      name: "ソフトウェア適格性確認テスト (SWE.6)",
      duration: 0,
      status: "todo" as TaskStatus,
      type: "regular" as TaskType,
      predecessors: [],
      progress: 0,
      isExpanded: true,
    };
    const g6 = {
      id: uuidv4(),
      name: "システム統合テスト (SYS.4-5)",
      duration: 0,
      status: "todo" as TaskStatus,
      type: "regular" as TaskType,
      predecessors: [],
      progress: 0,
      isExpanded: true,
    };

    // 要件定義
    const t1_1 = {
      id: uuidv4(),
      name: "システム要件分析・ユースケース定義",
      duration: 16,
      actualDuration: 0,
      status: "todo" as TaskStatus,
      type: "regular" as TaskType,
      predecessors: [],
      progress: 0,
      resourceId: res2.id,
      parentId: g1.id,
    };
    const t1_2 = {
      id: uuidv4(),
      name: "ソフトウェア要件抽出",
      duration: 16,
      actualDuration: 0,
      status: "todo" as TaskStatus,
      type: "regular" as TaskType,
      predecessors: [t1_1.id],
      progress: 0,
      resourceId: res2.id,
      parentId: g1.id,
    };
    const t1_3 = {
      id: uuidv4(),
      name: "ソフトウェア要件レビュー",
      duration: 8,
      actualDuration: 0,
      status: "todo" as TaskStatus,
      type: "regular" as TaskType,
      predecessors: [t1_2.id],
      progress: 0,
      resourceId: res3.id,
      parentId: g1.id,
    };
    const t2_1 = {
      id: uuidv4(),
      name: "システム適格性テスト計画策定",
      duration: 16,
      actualDuration: 0,
      status: "todo" as TaskStatus,
      type: "regular" as TaskType,
      predecessors: [t1_1.id],
      progress: 0,
      resourceId: res5.id,
      parentId: g1.id,
    };
    const t2_2 = {
      id: uuidv4(),
      name: "SW適格性テスト仕様書作成",
      duration: 24,
      actualDuration: 0,
      status: "todo" as TaskStatus,
      type: "regular" as TaskType,
      predecessors: [t1_3.id, t2_1.id],
      progress: 0,
      resourceId: res5.id,
      parentId: g1.id,
    };

    // 設計
    const t3_1 = {
      id: uuidv4(),
      name: "SW構成要素・I/F設計",
      duration: 24,
      actualDuration: 0,
      status: "todo" as TaskStatus,
      type: "regular" as TaskType,
      predecessors: [t1_3.id],
      progress: 0,
      resourceId: res3.id,
      parentId: g2.id,
    };
    const t3_2 = {
      id: uuidv4(),
      name: "AUTOSAR BSWスタック設計",
      duration: 16,
      actualDuration: 0,
      status: "todo" as TaskStatus,
      type: "regular" as TaskType,
      predecessors: [t3_1.id],
      progress: 0,
      resourceId: res4.id,
      parentId: g2.id,
    };
    const t3_3 = {
      id: uuidv4(),
      name: "アーキテクチャレビュー",
      duration: 8,
      actualDuration: 0,
      status: "todo" as TaskStatus,
      type: "regular" as TaskType,
      predecessors: [t3_2.id],
      progress: 0,
      resourceId: res3.id,
      parentId: g2.id,
    };
    const t4_1 = {
      id: uuidv4(),
      name: "SW結合テスト仕様書(BSW-ASW)",
      duration: 16,
      actualDuration: 0,
      status: "todo" as TaskStatus,
      type: "regular" as TaskType,
      predecessors: [t3_3.id],
      progress: 0,
      resourceId: res5.id,
      parentId: g2.id,
    };
    const t4_2 = {
      id: uuidv4(),
      name: "SW結合テスト仕様書(ASW間)",
      duration: 16,
      actualDuration: 0,
      status: "todo" as TaskStatus,
      type: "regular" as TaskType,
      predecessors: [t3_3.id],
      progress: 0,
      resourceId: res5.id,
      parentId: g2.id,
    };
    const t5_1 = {
      id: uuidv4(),
      name: "制御アルゴリズム(MBD)詳細設計",
      duration: 24,
      actualDuration: 0,
      status: "todo" as TaskStatus,
      type: "regular" as TaskType,
      predecessors: [t3_3.id],
      progress: 0,
      resourceId: res4.id,
      parentId: g2.id,
    };
    const t5_2 = {
      id: uuidv4(),
      name: "非MBDモジュール詳細設計",
      duration: 16,
      actualDuration: 0,
      status: "todo" as TaskStatus,
      type: "regular" as TaskType,
      predecessors: [t3_3.id],
      progress: 0,
      resourceId: res4.id,
      parentId: g2.id,
    };

    // 実装・単体テスト
    const t7_1 = {
      id: uuidv4(),
      name: "OS/MCALコンフィグレーション",
      duration: 16,
      actualDuration: 0,
      status: "todo" as TaskStatus,
      type: "regular" as TaskType,
      predecessors: [t3_3.id],
      progress: 0,
      resourceId: res4.id,
      parentId: g3.id,
    };
    const t7_2 = {
      id: uuidv4(),
      name: "RTE/COM等BSW設定",
      duration: 24,
      actualDuration: 0,
      status: "todo" as TaskStatus,
      type: "regular" as TaskType,
      predecessors: [t7_1.id],
      progress: 0,
      resourceId: res4.id,
      parentId: g3.id,
    };
    const t8_1 = {
      id: uuidv4(),
      name: "ASW MBDモデルコード生成",
      duration: 8,
      actualDuration: 0,
      status: "todo" as TaskStatus,
      type: "regular" as TaskType,
      predecessors: [t5_1.id],
      progress: 0,
      resourceId: res4.id,
      parentId: g3.id,
    };
    const t8_2 = {
      id: uuidv4(),
      name: "CDD実装",
      duration: 24,
      actualDuration: 0,
      status: "todo" as TaskStatus,
      type: "regular" as TaskType,
      predecessors: [t5_2.id],
      progress: 0,
      resourceId: res4.id,
      parentId: g3.id,
    };
    const t8_3 = {
      id: uuidv4(),
      name: "ASW手書きロジック実装",
      duration: 16,
      actualDuration: 0,
      status: "todo" as TaskStatus,
      type: "regular" as TaskType,
      predecessors: [t5_2.id],
      progress: 0,
      resourceId: res4.id,
      parentId: g3.id,
    };
    const t9_1 = {
      id: uuidv4(),
      name: "ASW(MILS) 単体テスト実施",
      duration: 24,
      actualDuration: 0,
      status: "todo" as TaskStatus,
      type: "regular" as TaskType,
      predecessors: [t8_1.id, t8_3.id],
      progress: 0,
      resourceId: res5.id,
      parentId: g3.id,
    };
    const t9_2 = {
      id: uuidv4(),
      name: "CDD/BSW(SILS) 単体テスト実施",
      duration: 24,
      actualDuration: 0,
      status: "todo" as TaskStatus,
      type: "regular" as TaskType,
      predecessors: [t7_2.id, t8_2.id],
      progress: 0,
      resourceId: res5.id,
      parentId: g3.id,
    };

    // 結合テスト
    const t10_1 = {
      id: uuidv4(),
      name: "RTEベース ASW間結合テスト",
      duration: 24,
      actualDuration: 0,
      status: "todo" as TaskStatus,
      type: "regular" as TaskType,
      predecessors: [t4_1.id, t4_2.id, t9_1.id],
      progress: 0,
      resourceId: res5.id,
      parentId: g4.id,
    };
    const t10_2 = {
      id: uuidv4(),
      name: "BSW-ASWスタック結合テスト",
      duration: 32,
      actualDuration: 0,
      status: "todo" as TaskStatus,
      type: "regular" as TaskType,
      predecessors: [t4_1.id, t4_2.id, t9_2.id, t10_1.id],
      progress: 0,
      resourceId: res4.id,
      parentId: g4.id,
    };

    // 適格性確認
    const t11_1 = {
      id: uuidv4(),
      name: "HILS環境構築(プラントモデル)",
      duration: 16,
      actualDuration: 0,
      status: "todo" as TaskStatus,
      type: "regular" as TaskType,
      predecessors: [t10_2.id],
      progress: 0,
      resourceId: res5.id,
      parentId: g5.id,
    };
    const t11_2 = {
      id: uuidv4(),
      name: "自動テストシナリオ作成・デバッグ",
      duration: 24,
      actualDuration: 0,
      status: "todo" as TaskStatus,
      type: "regular" as TaskType,
      predecessors: [t2_2.id, t11_1.id],
      progress: 0,
      resourceId: res5.id,
      parentId: g5.id,
    };
    const t11_3 = {
      id: uuidv4(),
      name: "HILS SW要件適格性テスト実行",
      duration: 32,
      actualDuration: 0,
      status: "todo" as TaskStatus,
      type: "regular" as TaskType,
      predecessors: [t11_2.id],
      progress: 0,
      resourceId: res5.id,
      parentId: g5.id,
    };

    // システム統合
    const t12_1 = {
      id: uuidv4(),
      name: "実機ECUフラッシュ・環境立ち上げ",
      duration: 16,
      actualDuration: 0,
      status: "todo" as TaskStatus,
      type: "regular" as TaskType,
      predecessors: [t11_3.id],
      progress: 0,
      resourceId: res4.id,
      parentId: g6.id,
    };
    const t12_2 = {
      id: uuidv4(),
      name: "ネットワーク(CAN/LIN)通信テスト",
      duration: 16,
      actualDuration: 0,
      status: "todo" as TaskStatus,
      type: "regular" as TaskType,
      predecessors: [t12_1.id],
      progress: 0,
      resourceId: res2.id,
      parentId: g6.id,
    };
    const t12_3 = {
      id: uuidv4(),
      name: "車両機能統合テスト・適合(Calib)",
      duration: 32,
      actualDuration: 0,
      status: "todo" as TaskStatus,
      type: "regular" as TaskType,
      predecessors: [t12_2.id],
      progress: 0,
      resourceId: res2.id,
      parentId: g6.id,
    };

    const pb = {
      id: uuidv4(),
      name: "プロジェクトバッファ",
      duration: 64,
      status: "todo" as TaskStatus,
      type: "project_buffer" as TaskType,
      predecessors: [t12_3.id],
      progress: 0,
    };

    const tasksArray: Task[] = [
      g1,
      t1_1,
      t1_2,
      t1_3,
      t2_1,
      t2_2,
      g2,
      t3_1,
      t3_2,
      t3_3,
      t4_1,
      t4_2,
      t5_1,
      t5_2,
      g3,
      t7_1,
      t7_2,
      t8_1,
      t8_2,
      t8_3,
      t9_1,
      t9_2,
      g4,
      t10_1,
      t10_2,
      g5,
      t11_1,
      t11_2,
      t11_3,
      g6,
      t12_1,
      t12_2,
      t12_3,
      pb,
    ] as any;

    const todayStr = new Date().toISOString().split("T")[0];
    const dummyLogs: DailyLog[] = [];
    tasksArray.forEach((t) => {
      if (t.actualDuration && t.actualDuration > 0) {
        dummyLogs.push({
          id: uuidv4(),
          taskId: t.id,
          date: todayStr,
          hours: t.actualDuration,
          resourceId: t.resourceId, // Use task's resourceId as default
        });
      }
    });

    set({
      resources: [res1, res2, res3, res4, res5],
      tasks: tasksArray,
      dailyLogs: dummyLogs,
      isLoading: false,
      projectStartDate: new Date(new Date().setHours(0, 0, 0, 0)),
    });
    get().recalculateSchedule(get().projectStartDate);
    get().saveUserPreferences();
    get().saveData();
  }),

  reorderTasks: (activeId: string, overId: string) => {
    set((state) => {
      const oldIndex = state.tasks.findIndex((t) => t.id === activeId);
      const newIndex = state.tasks.findIndex((t) => t.id === overId);
      if (oldIndex === -1 || newIndex === -1) return state;

      const newTasks = [...state.tasks];
      const [removed] = newTasks.splice(oldIndex, 1);
      newTasks.splice(newIndex, 0, removed);
      return { tasks: newTasks };
    });
    get().saveData();
  },

  setCurrentUserId: (id) => {
    if (typeof window !== "undefined") {
      localStorage.setItem("ccpm_current_user_id", id);
    }
    set({ currentUserId: id });
    get().loadUserPreferences();
  },

  loadUserPreferences: () => {
    if (typeof window === "undefined") return;
    const state = get();
    if (!state.currentProjectId || !state.currentUserId) return;

    const preferences = loadPreferences(
      localStorage,
      state.currentUserId,
      state.currentProjectId,
      {
        activeView: state.activeView,
        ganttSettings: state.ganttSettings,
        expandedTaskIds: state.tasks
          .filter((task) => task.isExpanded)
          .map((task) => task.id),
      },
    );
    const expandedTaskIds = new Set(preferences.expandedTaskIds);
    set({
      activeView: preferences.activeView,
      ganttSettings: preferences.ganttSettings,
      tasks: state.tasks.map((task) => ({
        ...task,
        isExpanded: expandedTaskIds.has(task.id),
      })),
    });
  },

  saveUserPreferences: (updates = {}) => {
    if (typeof window === "undefined") return;
    const state = get();
    if (!state.currentProjectId || !state.currentUserId) return;

    const current: UserPreferences = {
      activeView: state.activeView,
      ganttSettings: state.ganttSettings,
      expandedTaskIds: state.tasks
        .filter((task) => task.isExpanded)
        .map((task) => task.id),
    };
    savePreferences(
      localStorage,
      state.currentUserId,
      state.currentProjectId,
      {
        ...current,
        ...updates,
        ganttSettings: {
          ...current.ganttSettings,
          ...updates.ganttSettings,
        },
      },
    );
  },

  restoreVersion: (id) => {
    const version = get().versions.find((v) => v.id === id);
    if (!version) return;
    const data = version.data;

    // We parse similarly to fetchData
    const seenIds = new Set<string>();
    const tasks = (data.tasks || []).map((t: any) => {
      let tid = t.id;
      if (seenIds.has(tid)) {
        tid = uuidv4();
      }
      seenIds.add(tid);

      return {
        ...t,
        id: tid,
        duration: typeof t.duration === "number" && !isNaN(t.duration) ? t.duration : 0,
        resourcePredecessors: t.resourcePredecessors ?? [],
        startDate: t.startDate ? new Date(t.startDate) : undefined,
        endDate: t.endDate ? new Date(t.endDate) : undefined,
        earlyStart: t.earlyStart ? new Date(t.earlyStart) : undefined,
        earlyFinish: t.earlyFinish ? new Date(t.earlyFinish) : undefined,
        lateStart: t.lateStart ? new Date(t.lateStart) : undefined,
        lateFinish: t.lateFinish ? new Date(t.lateFinish) : undefined,
        manualStartDate: t.manualStartDate ? new Date(t.manualStartDate) : undefined,
        manualEndDate: t.manualEndDate ? new Date(t.manualEndDate) : undefined,
        baselineEarlyStart: t.baselineEarlyStart ? new Date(t.baselineEarlyStart) : undefined,
        baselineEarlyFinish: t.baselineEarlyFinish ? new Date(t.baselineEarlyFinish) : undefined,
        baselineEndOfFeedingBuffer: t.baselineEndOfFeedingBuffer ? new Date(t.baselineEndOfFeedingBuffer) : undefined,
      };
    });

    let parsedBufferConfig = {
      type: "ratio" as const,
      ratio: 50,
      hours: 80,
      endDate: null as Date | null,
      feedingBufferRatio: 50,
      feedingBufferMode: "task" as const,
    };
    if (data.bufferConfig) {
      parsedBufferConfig = {
        ...data.bufferConfig,
        feedingBufferRatio: data.bufferConfig.feedingBufferRatio || 50,
        feedingBufferMode: data.bufferConfig.feedingBufferMode || "task",
        endDate: data.bufferConfig.endDate ? new Date(data.bufferConfig.endDate) : null,
      };
    } else if (data.projectBufferRatio !== undefined) {
      parsedBufferConfig.ratio = data.projectBufferRatio;
    }

    let projectStartDate = new Date();
    if (data.projectStartDate) {
      projectStartDate = new Date(data.projectStartDate);
    } else {
      projectStartDate.setHours(0, 0, 0, 0);
    }

    const d = new Date(version.timestamp);
    const dateStr = d.toLocaleString('ja-JP', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
    const newVersion: ProjectVersion = {
      id: uuidv4(),
      timestamp: new Date().toISOString(),
      author:
        get().globalUsers.find((user) => user.id === get().currentUserId)
          ?.name || "Local User",
      message: `${dateStr} のバージョンに復元しました`,
      data: {
        tasks,
        resources: data.resources || [],
        dailyLogs: data.dailyLogs || [],
        taskStatusLogs: data.taskStatusLogs || [],
        dailyScrumRecords: data.dailyScrumRecords || {},
        countermeasures: data.countermeasures || [],
        nonTaskLogs: data.nonTaskLogs || [],
        feverHistory: data.feverHistory || [],
        feverZones: data.feverZones || {
          startRed: 10,
          startYellow: 5,
          endRed: 80,
          endYellow: 60,
        },
        bufferConfig: parsedBufferConfig,
        ganttSettings: data.ganttSettings
          ? {
              ...defaultGanttSettings,
              ...data.ganttSettings,
            }
          : defaultGanttSettings,
        projectStartDate,
      }
    };

    set({
      tasks,
      resources: data.resources || [],
      dailyLogs: data.dailyLogs || [],
      taskStatusLogs: data.taskStatusLogs || [],
      dailyScrumRecords: data.dailyScrumRecords || {},
      countermeasures: data.countermeasures || [],
      nonTaskLogs: data.nonTaskLogs || [],
      feverHistory: data.feverHistory || [],
      feverZones: data.feverZones || {
        startRed: 10,
        startYellow: 5,
        endRed: 80,
        endYellow: 60,
      },
      bufferConfig: parsedBufferConfig,
      ganttSettings: data.ganttSettings
        ? {
            ...defaultGanttSettings,
            ...data.ganttSettings,
            columns: data.ganttSettings.columns || defaultGanttColumns,
          }
        : defaultGanttSettings,
      projectStartDate,
      workingHoursPerDay: data.workingHoursPerDay || 6,
      versions: pruneVersions([...get().versions, newVersion]),
    }, { restore: true });

    get().recalculateSchedule(projectStartDate);
    // saveData() 内でさらに自動的に差分履歴が作られないように、ここでは saveData() ではなく storageManager.save() を直接呼ぶか、もしくはそのまま saveData() を呼ぶが、直近のデータと一致するため差分追加はスキップされるはず。
    get().saveData();
  },

  togglePinVersion: (id) => {
    const currentVersions = get().versions;
    const version = currentVersions.find((candidate) => candidate.id === id);
    if (!version) return;

    if (!version.pinned && !canPinMore(currentVersions)) {
      notify({
        tone: "warning",
        message: "これ以上ピン留めできません",
        detail: `ピン留めは最大${MAX_PINNED_VERSIONS}件です。各版はプロジェクト全体の複製を含むため、保存容量を守るために上限があります。`,
      });
      return;
    }

    const versions = currentVersions.map((candidate) =>
      candidate.id === id
        ? { ...candidate, pinned: !candidate.pinned }
        : candidate,
    );
    set({ versions });
    get().saveData();
  },

  retrySave: () => {
    set({ saveFailure: null });
    // 待機中は既に消えているため saveDataNow では再保存にならない。
    // saveData で待機を積み直す。
    get().saveData();
  },

  saveData: async () => {
    if (saveTimeout) clearTimeout(saveTimeout);
    const context = capturePendingSave();
    if (!context) return;
    const { projectId, adapter } = context;
    pendingSaveContext = { projectId, adapter };
    // 変更を受け付けた時点で未保存であることを示す
    set({ saveState: "pending" });
    saveTimeout = setTimeout(() => {
      saveTimeout = null;
      const pendingContext = pendingSaveContext;
      pendingSaveContext = null;
      if (!pendingContext) return;
      // 切り替え側でフラッシュしていれば、ここで文脈がずれることはない。
      // ずれていたらフラッシュ漏れなので、黙って別プロジェクトへ書かずに捨てる。
      if (
        get().currentProjectId !== pendingContext.projectId ||
        storageManager.getAdapter() !== pendingContext.adapter
      ) {
        console.error(
          "保存待ちの文脈がずれたため書き込みを中止しました",
          pendingContext.projectId,
        );
        return;
      }
      get().recordFeverSnapshot(true); // 自動記録
      void enqueueSave(() =>
        performSave(pendingContext.projectId, pendingContext.adapter),
      ).catch(() => undefined);
    }, 500);
  },

  saveDataNow: async () => {
    const context = pendingSaveContext;
    cancelPendingSave();
    if (!context) {
      // 待機中が無いなら書くものは無い。ただしデバウンスが既に発火して
      // 書き込み中の場合があるので、キューの末尾までは待つ。
      await enqueueSave(async () => {});
      return;
    }
    get().recordFeverSnapshot(true);
    await enqueueSave(() => performSave(context.projectId, context.adapter));
  },

  autoPlaceFeedingBuffers: () => {
    set((state) => ({ tasks: removeFeedingBuffers(state.tasks) }));
    // 合流バッファ抜きの状態でクリティカル判定とslackを求め直す。
    // insertFeedingBuffers はその結果を使うため、この順序を変えてはならない。
    get().recalculateSchedule(get().projectStartDate);

    set((state) => ({
      tasks: insertFeedingBuffers(
        state.tasks,
        get().bufferConfig.feedingBufferRatio,
        state.workingHoursPerDay,
      ),
    }));
    get().recalculateSchedule(get().projectStartDate);
    get().saveData();
  },

  addTask: (task) => {
    const newTask: Task = {
      id: uuidv4(),
      name: task.name || "New Task",
      duration: task.duration || 1,
      ...(task.isUnestimated === true ? { isUnestimated: true } : {}),
      ...(task.quantityTotal !== undefined && task.remainingOverridden === true ? { remainingOverridden: true } : {}),
      ...Object.fromEntries(QUANTITY_FIELDS.filter(field => task[field] !== undefined).map(field => [field, task[field]])),
      status: task.status || (task.progress === 100 ? "done" : "todo"),
      type: task.type || "regular",
      predecessors: task.predecessors || [],
      resourcePredecessors: task.resourcePredecessors
        ? [...task.resourcePredecessors]
        : [],
      progress: task.progress ?? (task.status === "done" ? 100 : 0),
      resourceId: task.resourceId,
      position: task.position,
      parentId: task.parentId,
      manualStartDate: task.manualStartDate,
      manualEndDate: task.manualEndDate,
    };
    Object.assign(newTask, validateActualDateUpdates(newTask, task, [...get().tasks, newTask]));
    set((state) => ({ tasks: [...state.tasks, newTask] }));
    get().recalculateSchedule(get().projectStartDate);
    get().saveData();
  },

  addTasks: (newTasksArray) => {
    const mappedTasks = newTasksArray.map((task) => ({
      id: uuidv4(),
      name: task.name || "New Task",
      duration: task.duration || 1,
      ...(task.isUnestimated === true ? { isUnestimated: true } : {}),
      ...(task.quantityTotal !== undefined && task.remainingOverridden === true ? { remainingOverridden: true } : {}),
      ...Object.fromEntries(QUANTITY_FIELDS.filter(field => task[field] !== undefined).map(field => [field, task[field]])),
      status: task.status || (task.progress === 100 ? "done" : "todo"),
      type: task.type || "regular",
      predecessors: task.predecessors || [],
      resourcePredecessors: task.resourcePredecessors
        ? [...task.resourcePredecessors]
        : [],
      progress: task.progress ?? (task.status === "done" ? 100 : 0),
      resourceId: task.resourceId,
      position: task.position,
      parentId: task.parentId,
      manualStartDate: task.manualStartDate,
      manualEndDate: task.manualEndDate,
    }));
    mappedTasks.forEach((task, index) => Object.assign(task,
      validateActualDateUpdates(task, newTasksArray[index], [...get().tasks, ...mappedTasks])));
    try {
      assertAcyclicLeafDependencies([...get().tasks, ...mappedTasks]);
    } catch (error) {
      notify({ tone: "error", message: describeError(error) });
      return;
    }
    set((state) => ({ tasks: [...state.tasks, ...mappedTasks] }));
    get().recalculateSchedule(get().projectStartDate);
    get().saveData();
  },

  updateTask: (id, updates) => {
    if ("actualStartDate" in updates || "actualEndDate" in updates) {
      const state = get();
      const task = state.tasks.find(item => item.id === id);
      if (!task) return;
      if (Object.keys(updates).every(key => key === "actualStartDate" || key === "actualEndDate")) {
        updates = validateActualDateUpdates(task, updates, state.tasks, state.dailyLogs, state.taskStatusLogs);
        if (!Object.keys(updates).length) return;
        const candidate = { ...task, ...updates };
        const tasks = state.tasks.map(item => {
          if (item.id !== id) return item;
          const next = { ...item, ...updates };
          if (next.actualStartDate === undefined) delete next.actualStartDate;
          if (next.actualEndDate === undefined) delete next.actualEndDate;
          return next;
        });
        const feverHistory = reviseActualEndHistory(state, { ...state, tasks }, task, candidate);
        set({ tasks, feverHistory }, { actualDatesOnly: true });
        get().saveData();
        return;
      }
    }
    // 印のみの操作では、工数・進捗・状態の連動や日程再計算を行わない。
    if (Object.keys(updates).length === 1 && "isUnestimated" in updates) {
      const task = get().tasks.find((item) => item.id === id);
      const marked = updates.isUnestimated === true && !get().tasks.some((item) => item.parentId === id);
      if (!task || (marked ? task.isUnestimated === true : !("isUnestimated" in task))) return;
      set((state) => ({ tasks: state.tasks.map((item) => {
        if (item.id !== id) return item;
        const next = { ...item };
        if (marked) next.isUnestimated = true;
        else delete next.isUnestimated;
        return next;
      }) }));
      get().saveData();
      return;
    }
    if (updates.quantityDone !== undefined) {
      const state = get();
      const task = state.tasks.find(item => item.id === id);
      if (!task || state.tasks.some(item => item.parentId === id)) return;
      const date = updates.asOfDate || toLocalDateStr(new Date());
      const derived = quantityProgressUpdates(task, updates.quantityDone, date, state.taskStatusLogs);
      if (!derived) return;
      const conflict = laterQuantityConflict(id, date, updates.quantityDone, state.taskStatusLogs);
      if (conflict) {
        const [, month, day] = conflict.date.split("-").map(Number);
        notify({ tone: "warning", message: `あとの日（${month}月${day}日）の件数より多くなっています` });
      }
      if (derived.remainingDuration === undefined) {
        const laterLogs = state.taskStatusLogs.filter(log => log.taskId === id && log.date > date)
          .sort((a, b) => b.date.localeCompare(a.date));
        const isLatestQuantity = !laterLogs.some(log => log.quantityDone !== undefined);
        const updatesCurrent = isLatestQuantity && laterLogs.length > 0;
        // 後日に件数記録があれば従来どおり履歴だけを変更する。
        // 累計が現在まで届く場合は入力日の時間と現在の時間を別々に導く。
        set(state => {
          const existing = state.taskStatusLogs.find(log => log.taskId === id && log.date === date);
          const actualOnDate = state.dailyLogs.filter(log => log.taskId === id && log.date <= date)
            .reduce((sum, log) => sum + log.hours, 0);
          const historical = updatesCurrent && !(existing && task.remainingOverridden === true)
            ? deriveQuantityStatus(updates.quantityDone!, task.quantityTotal!, actualOnDate, task.duration)
            : existing ?? quantityStatusForDate(task, updates.quantityDone!, date, state.dailyLogs, state.taskStatusLogs);
          if (!historical) return state;
          const logs = existing ? state.taskStatusLogs.map(log => log === existing ? { ...log, ...historical, quantityDone: updates.quantityDone } : log)
            : [...state.taskStatusLogs, { id: uuidv4(), taskId: id, date, progress: historical.progress,
              remainingDuration: historical.remainingDuration, quantityDone: updates.quantityDone }];
          return { taskStatusLogs: logs, ...(isLatestQuantity && !updatesCurrent ? { tasks: state.tasks.map(item => {
            if (item.id !== id) return item;
            const next = { ...item }; delete next.remainingOverridden; return next;
          }) } : {}) };
        }, { taskId: id, status: updates.status, date: updatesCurrent ? laterLogs[0].date : date,
          historical: updates.status === undefined && !isLatestQuantity });
        if (updatesCurrent) get().recalculateSchedule(get().projectStartDate);
        get().saveData();
        return;
      }
      updates = { ...updates, ...derived, remainingOverridden: undefined };
    }
    const before = get().tasks.find(task => task.id === id);
    if (before?.quantityTotal !== undefined && updates.remainingDuration !== undefined && updates.quantityDone === undefined) {
      updates = { ...updates, remainingOverridden: true };
    }
    const removing = "quantityTotal" in updates && updates.quantityTotal === undefined;
    if (!removing && before?.quantityTotal !== undefined && "quantityUnit" in updates
      && (before.quantityUnit || "件") !== (updates.quantityUnit || "件")) {
      notify({ tone: "info", message: `単位を変えました。終わった件数（${before.quantityDone ?? 0}）はそのまま引き継ぎます。` });
    }
    if (updates.quantityTotal !== undefined && updates.quantityTotal !== before?.quantityTotal
      && (before?.quantityDone ?? 0) > updates.quantityTotal && !get().tasks.some(task => task.parentId === id)) {
      notify({ tone: "warning", message: "全体の件数より多くなっています。全体の件数を見直してください。" });
    }
    // 件数設定も共有の状態確定処理を通す。完了を取り消す判断はここでは行わない。
    if (Object.keys(updates).length > 0 && Object.keys(updates).every(key => QUANTITY_FIELDS.some(field => field === key))) {
      set(state => ({ tasks: state.tasks.map(task => {
        if (task.id !== id) return task;
        const next = { ...task, ...updates };
        for (const field of QUANTITY_FIELDS) if (next[field] === undefined) delete next[field];
        return next;
      }), ...(removing ? { taskStatusLogs: state.taskStatusLogs.map(log => {
        if (log.taskId !== id || !Object.hasOwn(log, "quantityDone")) return log;
        const next = { ...log }; delete next.quantityDone; return next;
      }) } : {}) }));
      if (updates.quantityTotal !== undefined && before?.quantityTotal !== updates.quantityTotal) get().recalculateSchedule(get().projectStartDate);
      get().saveData();
      return;
    }
    // WBS・PERT・ガントなど、どの編集経路でも変更前に循環を拒否する。
    if (updates.predecessors || updates.resourcePredecessors) {
      try {
        assertSchedulableDependencies(get().tasks.map(t => t.id === id ? { ...t, ...updates } : t));
      } catch (error) {
        notify({ tone: "error", message: describeError(error) });
        return;
      }
    } else if ("parentId" in updates) {
      // インデントなどの階層変更で、親タスク経由の循環ができないようにする。
      try {
        assertAcyclicLeafDependencies(get().tasks.map(t => t.id === id ? { ...t, ...updates } : t));
      } catch (error) {
        notify({ tone: "error", message: describeError(error) });
        return;
      }
    }
    let statusLogUpdated = false;
    let targetDateStr = updates.asOfDate;
    set((state) => {
      const todayStr = (() => {
        const d = new Date();
        d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
        return d.toISOString().split("T")[0];
      })();
      const dateToLog = updates.asOfDate || todayStr;
      if (!targetDateStr) targetDateStr = dateToLog;
      let newTaskStatusLogs = [...state.taskStatusLogs];

      const newTasks = state.tasks.map((t) => {
        if (t.id === id) {
          let newDuration = updates.duration ?? t.duration;
          let newProgress = updates.progress ?? t.progress;
          let newStatus = updates.status ?? t.status;
          let newActualDuration =
            updates.actualDuration ??
            (t.actualDuration !== undefined ? t.actualDuration : 0);

          let newRemainingDuration = t.remainingDuration;
          if (updates.remainingDuration !== undefined) {
            newRemainingDuration = updates.remainingDuration;
          } else if (updates.duration !== undefined && updates.progress === undefined) {
            newRemainingDuration = Math.max(0, roundWorkHours(newDuration - newActualDuration));
          } else {
            newRemainingDuration = t.remainingDuration !== undefined
              ? t.remainingDuration
              : Math.max(0, roundWorkHours(newDuration - newActualDuration));
          }

          // Kanban 等から status だけ変更された場合、progress 等を追従させる
          if (updates.status !== undefined && updates.progress === undefined) {
            if (updates.status === "todo") {
              newProgress = 0;
              newRemainingDuration = Math.max(0, roundWorkHours(newDuration - newActualDuration));
            } else if (updates.status === "done") {
              newProgress = 100;
              newRemainingDuration = 0;
            } else if (updates.status === "in_progress" && newProgress >= 100) {
              newProgress = 50; // doneから戻した場合、とりあえず50%にする
              if (newRemainingDuration === 0) {
                newRemainingDuration = Math.max(0, roundWorkHours(newDuration - newActualDuration));
              }
            } else if (updates.status === "in_progress" && newProgress === 0) {
              // todoから移した場合
              newProgress = 10; // 少し進捗した扱いにする（任意）
            } else if (updates.status === "on_hold") {
              // on_hold の場合は進捗を維持
            }
          }

          if (
            updates.progress !== undefined &&
            updates.actualDuration === undefined &&
            updates.remainingDuration === undefined
          ) {
            // 進捗を更新したときに残工数を自動で計算する
            newRemainingDuration = Math.max(
              0,
              roundWorkHours(newDuration * (1 - newProgress / 100)),
            );
          } else if (
            updates.actualDuration !== undefined ||
            updates.remainingDuration !== undefined ||
            updates.duration !== undefined
          ) {
            // 実績、残工数、見積を更新したときは、進捗率を自動で同期する
            const expected = newActualDuration + newRemainingDuration;
            if (expected > 0) {
              newProgress = Math.round((newActualDuration / expected) * 100);
            } else {
              newProgress = 0;
            }
          }

          // 進捗100%なら確実にdone
          if (newProgress >= 100) {
            newProgress = 100;
            newRemainingDuration = 0;
            newStatus = "done";
          } else if (newProgress < 100 && newProgress > 0) {
            if (newStatus !== "on_hold") newStatus = "in_progress";
          } else if (newProgress === 0) {
            if (newStatus !== "on_hold") newStatus = "todo";
          }

          // If the user manually updated progress or remainingDuration (or actualDuration from chart)
          if (
            updates.progress !== undefined ||
            updates.remainingDuration !== undefined ||
            updates.actualDuration !== undefined ||
            updates.status !== undefined
          ) {
            statusLogUpdated = true;
            const existingIdx = newTaskStatusLogs.findIndex(
              (l) => l.taskId === id && l.date === dateToLog,
            );
            if (existingIdx >= 0) {
              newTaskStatusLogs[existingIdx] = {
                ...newTaskStatusLogs[existingIdx],
                progress: newProgress,
                ...(updates.quantityDone !== undefined ? { quantityDone: updates.quantityDone } : {}),
                remainingDuration: newRemainingDuration,
              };
            } else {
              newTaskStatusLogs.push({
                id: uuidv4(),
                taskId: id,
                date: dateToLog,
                progress: newProgress,
                ...(updates.quantityDone !== undefined ? { quantityDone: updates.quantityDone } : {}),
                remainingDuration: newRemainingDuration,
              });
            }
          }

          const filteredUpdates = { ...updates };
          delete filteredUpdates.asOfDate;

          let finalTask = { ...t, ...filteredUpdates };
          for (const field of QUANTITY_FIELDS) if (finalTask[field] === undefined) delete finalTask[field];
          if (("isUnestimated" in updates && updates.isUnestimated !== true)
            || updates.duration !== undefined) delete finalTask.isUnestimated;

          // 「手動で状態を変える操作」では computeTaskStatus を呼ばず、入力された値を尊重する
          if (newProgress !== undefined) finalTask.progress = newProgress;
          if (newStatus !== undefined) finalTask.status = newStatus as any;
          if (newRemainingDuration !== undefined) finalTask.remainingDuration = newRemainingDuration;
          if (newActualDuration !== undefined) finalTask.actualDuration = newActualDuration;

          // 工数・進捗・状態の連動後に実績日付を検証し、不正な項目だけを除く。
          if ("actualStartDate" in filteredUpdates || "actualEndDate" in filteredUpdates) {
            const base = { ...finalTask, actualStartDate: t.actualStartDate, actualEndDate: t.actualEndDate };
            finalTask = { ...base, ...validateActualDateUpdates(base, filteredUpdates, state.tasks, state.dailyLogs, state.taskStatusLogs) };
            for (const field of ["actualStartDate", "actualEndDate"] as const) {
              if (finalTask[field] === undefined) delete finalTask[field];
            }
          }

          return finalTask;
        }
        return t;
      });

      if ("quantityTotal" in updates && updates.quantityTotal === undefined) newTaskStatusLogs = newTaskStatusLogs.map(log => {
        if (log.taskId !== id) return log;
        const next = { ...log }; delete next.quantityDone; return next;
      });
      return { tasks: newTasks, taskStatusLogs: newTaskStatusLogs };
    }, { taskId: id, status: updates.status, remainingSpecified: updates.remainingDuration !== undefined && updates.quantityDone === undefined,
      date: updates.progress !== undefined || updates.remainingDuration !== undefined || updates.actualDuration !== undefined || updates.status !== undefined
        ? updates.asOfDate || toLocalDateStr(new Date()) : undefined });

    get().recalculateSchedule(get().projectStartDate);
    if (updates.isExpanded !== undefined) {
      get().saveUserPreferences();
    }
    get().saveData();
    if (statusLogUpdated && targetDateStr) {
      get().recordFeverSnapshot(false, targetDateStr);
    }
  },

  reorderTask: (sourceId, targetId, position) => {
    let dependencyError: unknown;
    set((state) => {
      const sourceIndex = state.tasks.findIndex((t) => t.id === sourceId);
      if (sourceIndex === -1 || sourceId === targetId) return state;

      const newTasks = [...state.tasks];
      const [sourceTask] = newTasks.splice(sourceIndex, 1);

      const adjustedTargetIndex = newTasks.findIndex((t) => t.id === targetId);
      if (adjustedTargetIndex === -1) return state;
      const targetTask = newTasks[adjustedTargetIndex];

      const newSourceTask = { ...sourceTask };

      let insertIndex = adjustedTargetIndex;
      if (position === "before") {
        newSourceTask.parentId = targetTask.parentId;
      } else {
        insertIndex = adjustedTargetIndex + 1;
        const gatherDescendants = (parentId: string) => {
          const children = newTasks.filter((t) => t.parentId === parentId);
          for (const child of children) {
            const idx = newTasks.findIndex((t) => t.id === child.id);
            if (idx >= insertIndex) insertIndex = idx + 1;
            gatherDescendants(child.id);
          }
        };
        gatherDescendants(targetTask.id);

        if (position === "inside") {
          newSourceTask.parentId = targetTask.id;
          newTasks[adjustedTargetIndex] = { ...targetTask, isExpanded: true }; // expand parent
        } else {
          newSourceTask.parentId = targetTask.parentId;
        }
      }

      // Cycle check
      const hasCycle = (
        taskId: string,
        parentId: string | undefined,
      ): boolean => {
        if (!parentId) return false;
        if (taskId === parentId) return true;
        const parent = newTasks.find((t) => t.id === parentId);
        return parent ? hasCycle(taskId, parent.parentId) : false;
      };

      if (hasCycle(newSourceTask.id, newSourceTask.parentId)) {
        return state;
      }

      newTasks.splice(insertIndex, 0, newSourceTask);

      // 移動先の階層で、親タスク経由の循環ができる移動は行わない。
      try {
        assertAcyclicLeafDependencies(newTasks);
      } catch (error) {
        dependencyError = error;
        return state;
      }

      return { tasks: newTasks };
    });
    if (dependencyError) {
      notify({ tone: "error", message: describeError(dependencyError) });
      return;
    }
    get().recalculateSchedule(get().projectStartDate);
    get().saveUserPreferences();
    get().saveData();
  },

  reorderTasksMulti: (sourceIds, targetId, position) => {
    let dependencyError: unknown;
    set((state) => {
      if (sourceIds.includes(targetId)) return state;

      let newTasks = [...state.tasks];
      const targetIndex = newTasks.findIndex((t) => t.id === targetId);
      if (targetIndex === -1) return state;
      const targetTask = newTasks[targetIndex];

      const extractTaskAndDescendants = (
        tId: string,
        extracted: Task[] = [],
      ) => {
        const idx = newTasks.findIndex((t) => t.id === tId);
        if (idx !== -1) {
          // 後段で parentId を書き換える。検証で中止したときに元の状態を変えないよう複製する。
          extracted.push({ ...newTasks.splice(idx, 1)[0] });
          const children = newTasks
            .filter((t) => t.parentId === tId)
            .map((t) => t.id);
          for (const cid of children) {
            extractTaskAndDescendants(cid, extracted);
          }
        }
        return extracted;
      };

      const allExtractedTasks: Task[] = [];
      const parentIdMap = new Map<string, string | undefined>();

      for (const sId of sourceIds) {
        if (allExtractedTasks.some((t) => t.id === sId)) continue;

        const sourceTaskIdx = state.tasks.findIndex((t) => t.id === sId);
        if (sourceTaskIdx !== -1) {
          const originalParentId = state.tasks[sourceTaskIdx].parentId;
          let newParentId = originalParentId;
          if (position === "before") {
            newParentId = targetTask.parentId;
          } else if (position === "inside") {
            newParentId = targetTask.id;
          } else if (position === "after") {
            newParentId = targetTask.parentId;
          }
          parentIdMap.set(sId, newParentId);

          const extracted = extractTaskAndDescendants(sId);
          allExtractedTasks.push(...extracted);
        }
      }

      const adjustedTargetIndex = newTasks.findIndex((t) => t.id === targetId);
      if (adjustedTargetIndex === -1) return state;

      let insertIndex = adjustedTargetIndex;
      if (position === "after") {
        insertIndex = adjustedTargetIndex + 1;
        const gatherDescendantsCount = (parentId: string): number => {
          const children = newTasks.filter((t) => t.parentId === parentId);
          let count = children.length;
          for (const child of children) {
            count += gatherDescendantsCount(child.id);
          }
          return count;
        };
        insertIndex += gatherDescendantsCount(targetTask.id);
      } else if (position === "inside") {
        newTasks[adjustedTargetIndex] = { ...targetTask, isExpanded: true };
        insertIndex = adjustedTargetIndex + 1;
      }

      // Cycle check for all roots
      const hasCycle = (
        taskId: string,
        parentId: string | undefined,
      ): boolean => {
        if (!parentId) return false;
        if (taskId === parentId) return true;
        // check against newly formed tree context (combined)
        const parent =
          newTasks.find((t) => t.id === parentId) ||
          allExtractedTasks.find((t) => t.id === parentId);
        return parent ? hasCycle(taskId, parent.parentId) : false;
      };

      for (const t of allExtractedTasks) {
        if (parentIdMap.has(t.id)) {
          t.parentId = parentIdMap.get(t.id);
          if (hasCycle(t.id, t.parentId)) {
            return state; // abort
          }
        }
      }

      newTasks.splice(insertIndex, 0, ...allExtractedTasks);

      try {
        assertAcyclicLeafDependencies(newTasks);
      } catch (error) {
        dependencyError = error;
        return state;
      }

      return { tasks: newTasks };
    });
    if (dependencyError) {
      notify({ tone: "error", message: describeError(dependencyError) });
      return;
    }
    get().recalculateSchedule(get().projectStartDate);
    get().saveUserPreferences();
    get().saveData();
  },

  deleteTask: (id) => {
    set((state) => {
      const targetTask = state.tasks.find((t) => t.id === id);
      // Remove task and also remove it from any predecessors lists
      const filtered = state.tasks.filter((t) => t.id !== id);
      return {
        tasks: filtered.map((t) => {
          const updatedTask = {
            ...t,
            predecessors: t.predecessors.filter((pid) => pid !== id),
            resourcePredecessors: (t.resourcePredecessors ?? []).filter(
              (pid) => pid !== id,
            ),
          };
          if (updatedTask.parentId === id) {
            updatedTask.parentId = targetTask?.parentId;
          }
          return updatedTask;
        }),
      };
    });
    get().recalculateSchedule(get().projectStartDate);
    get().saveUserPreferences();
    get().saveData();
  },

  applyWbsUpdates: async (entries) => {
    const projectId = get().currentProjectId;
    // 更新値と解決結果を先に固定し、親の再計算を次の行へ持ち込まない。
    const planned = entries.map((entry) => {
      const task = get().tasks.find((item) => item.id === entry.taskId);
      const updates = { ...entry.updates };
      if (task?.quantityTotal !== undefined && updates.remainingDuration !== undefined && updates.quantityDone === undefined) updates.remainingOverridden = true;
      const fields = new Set(Object.keys(updates) as (keyof Task)[]);
      if (entry.assigneeName !== undefined) fields.add("resourceId");
      return { ...entry, updates,
        originalValues: task ? [...fields].map((field) => [field, JSON.stringify(task[field])] as const) : null,
        resolution: entry.assigneeName === undefined ? undefined
          : resolveAssigneeDraft(entry.assigneeName, get().resources, task?.resourceId, null, { exactOnly: true }),
      };
    });
    let waitedForUser = false;
    const users = new Map<string, GlobalUser>();
    for (const entry of planned) {
      if (entry.resolution?.kind !== "create") continue;
      const name = entry.resolution.name;
      const key = normalizeAssigneeName(name);
      if (users.has(key)) continue;
      const pending = findOrCreateAssigneeUser(get(), name);
      const user = pending instanceof Promise ? (waitedForUser = true, await pending) : pending;
      users.set(key, user);
    }
    if (get().currentProjectId !== projectId) throw new Error("担当者の追加中にプロジェクトが切り替わりました");
    flushUndoSnapshot();
    endUndoGroup();
    let added = 0;
    // await はここから先に置かない。リソース追加と全行の変更を1つの履歴にする。
    for (const entry of planned) {
      const result = entry.resolution;
      if (result?.kind === "create") {
        const key = normalizeAssigneeName(result.name);
        let resource = get().resources.find((item) => normalizeAssigneeName(item.name) === key);
        if (!resource) {
          const user = users.get(key)!;
          get().addResource(resourceForAssignee(result.name, user, get().workingHoursPerDay));
          resource = get().resources.at(-1)!;
          added++;
        }
        entry.updates.resourceId = resource.id;
      } else if (result?.kind === "assign") entry.updates.resourceId = result.resourceId;
    }
    const before = get().tasks;
    const newTasks: Partial<Task>[] = [];
    const changes = planned.map((entry) => {
      const task = before.find((item) => item.id === entry.taskId);
      if (!entry.taskId) { newTasks.push(entry.updates); return null; }
      if (!task) return null;
      // 登録待ちの間に同じフィールドへ入った変更は、エントリ全体を落として優先する。
      if (waitedForUser && (entry.originalValues === null || entry.originalValues.some(([field, value]) =>
        JSON.stringify(task[field]) !== value))) return null;
      const hasChanges = Object.entries(entry.updates).some(([key, value]) =>
        JSON.stringify(task[key as keyof Task]) !== JSON.stringify(value));
      // フィールドの有無で連動計算が変わるため、差分がある行は全フィールドを渡す。
      // 同じ見積を確定しただけなら、duration の連動計算を起こさず印だけを外す。
      const onlyEstimateConfirmation = "isUnestimated" in entry.updates
        && entry.updates.isUnestimated === undefined
        && Object.entries(entry.updates).every(([key, value]) => key === "isUnestimated"
          || JSON.stringify(task[key as keyof Task]) === JSON.stringify(value));
      return hasChanges ? { id: task.id, updates: onlyEstimateConfirmation
        ? { isUnestimated: undefined } : entry.updates } : null;
    });
    for (const change of changes) {
      if (change && Object.keys(change.updates).length) get().updateTask(change.id, change.updates);
    }
    if (newTasks.length) get().addTasks(newTasks);
    flushUndoSnapshot();
    endUndoGroup();
    return added;
  },

  importTaskRows: async (rows, mode, durationIssues = []) => {
    const unestimatedRows = new Set(durationIssues.map((issue) => issue.rowIndex));
    if (!rows.length) throw new Error("取り込めるタスクの行がありません。");
    const initial = get();
    let projectChanged = false;
    const unsubscribe = useStore.subscribe((state, prev) => {
      if (state.currentProjectId !== prev.currentProjectId) projectChanged = true;
    });
    const users = new Map<string, GlobalUser>();
    try {
      for (const row of rows) {
        const key = normalizeAssigneeName(row.resourceName);
        if (!key || users.has(key) || get().resources.some((resource) => normalizeAssigneeName(resource.name) === key)) continue;
        const pending = findOrCreateAssigneeUser(get(), row.resourceName);
        users.set(key, pending instanceof Promise ? await pending : pending);
        if (projectChanged) throw new Error("担当者の追加中にプロジェクトが切り替わりました");
      }
      if (projectChanged) throw new Error("担当者の追加中にプロジェクトが切り替わりました");
      const current = get();
      // 上書きの確認後に行われた編集・実績入力を、非同期処理の完了で消さない。
      if (mode === "replace" && ["tasks", "resources", "dailyLogs", "taskStatusLogs", "feverHistory", "ganttSettings"].some(
        (key) => current[key as keyof State] !== initial[key as keyof State])) {
        throw new Error("登録待ちの間にデータが変更されました。内容を確認して再度取り込んでください。");
      }
      const resources = [...current.resources];
      for (const row of rows) {
        const key = normalizeAssigneeName(row.resourceName);
        if (key && !resources.some((resource) => normalizeAssigneeName(resource.name) === key)) {
          resources.push(resourceForAssignee(row.resourceName, users.get(key)!, current.workingHoursPerDay));
        }
      }
      const idMap = new Map<string, string>();
      for (const row of rows) if (!idMap.has(row.no)) idMap.set(row.no, uuidv4());
      const usedIds = new Set<string>();
      const importedTaskLinks = (row: TaskImportRow, isLeaf: boolean) => {
        // 終了日は、WBSの入力と同じく「その日の終わり＝翌日0時」で持つ。
        const end = isLeaf && row.endDate ? parseLocalDate(row.endDate) : undefined;
        end?.setDate(end.getDate() + 1);
        return {
          parentId: row.parentNo ? idMap.get(row.parentNo) : undefined,
          predecessors: row.predecessorNos.map((no, index) => idMap.get(no)
            ?? (mode === "append" ? current.tasks.find((task) => task.id === row.predecessorLabels[index] || task.name === row.predecessorLabels[index])?.id : undefined))
            .filter((id): id is string => id !== undefined),
          resourceId: row.resourceName ? resources.find((resource) => normalizeAssigneeName(resource.name) === normalizeAssigneeName(row.resourceName))?.id : undefined,
          ...(isLeaf && row.startDate ? { manualStartDate: parseLocalDate(row.startDate) } : {}),
          ...(end ? { manualEndDate: end } : {}),
        };
      };
      // 親の日付と残りは子から決まるため、WBSで入力できないのと同じく取り込まない。
      const parentNos = new Set(rows.map((row) => row.parentNo));
      const importDate = toLocalDateStr(new Date());
      const importedDailyLogs: DailyLog[] = [];
      const importedStatusLogs: TaskStatusLog[] = [];
      const imported: Task[] = rows.map((row, rowIndex) => {
        let id = idMap.get(row.no)!;
        if (usedIds.has(id)) id = uuidv4();
        usedIds.add(id);
        const { name, duration, actualDuration } = row;
        const quantityStatus = row.quantityTotal !== undefined
          ? deriveQuantityStatus(0, row.quantityTotal, actualDuration, duration) : null;
        const isLeaf = !parentNos.has(row.no);
        const remaining = isLeaf ? row.remainingDuration : undefined;
        if (remaining !== undefined) {
          // 残りを指定した行は、WBSで残りを入力したときと同じ値と記録にする。残り0は完了。
          const progress = remaining === 0 ? 100 : Math.min(99, Math.round(actualDuration / (actualDuration + remaining) * 100));
          importedStatusLogs.push({ id: uuidv4(), taskId: id, date: toLocalDateStr(new Date()), progress, remainingDuration: remaining });
          return {
            id, name, duration, actualDuration, type: "regular",
            ...(row.quantityTotal !== undefined ? { quantityTotal: row.quantityTotal, ...(row.quantityUnit ? { quantityUnit: row.quantityUnit } : {}), remainingOverridden: true } : {}),
            ...(unestimatedRows.has(rowIndex) ? { isUnestimated: true } : {}),
            status: remaining === 0 ? "done" : actualDuration > 0 ? "in_progress" : "todo",
            progress, remainingDuration: remaining,
            ...importedTaskLinks(row, isLeaf),
          };
        }
        return {
          id, name, duration, actualDuration, type: "regular",
          ...(row.quantityTotal !== undefined ? { quantityTotal: row.quantityTotal, ...(row.quantityUnit ? { quantityUnit: row.quantityUnit } : {}) } : {}),
          ...(unestimatedRows.has(rowIndex) ? { isUnestimated: true } : {}),
          status: quantityStatus ? actualDuration > 0 ? "in_progress" : "todo"
            : actualDuration >= duration ? "done" : actualDuration > 0 ? "in_progress" : "todo",
          progress: quantityStatus?.progress ?? (duration > 0 ? Math.min(100, Math.round(actualDuration / duration * 100)) : 0),
          remainingDuration: quantityStatus?.remainingDuration ?? Math.max(0, roundWorkHours(duration - actualDuration)),
          ...importedTaskLinks(row, isLeaf),
        };
      });
      imported.forEach((task, index) => {
        const row = rows[index];
        if (parentNos.has(row.no)) return;
        const start = row.actualStartDate ?? row.actualEndDate;
        if (!start) return;
        let end = task.status === "done" ? row.actualEndDate ?? importDate : importDate;
        if (end < start) end = start;
        if (row.actualDuration > 0) {
          const days: string[] = [];
          for (const day = parseLocalDate(start); toLocalDateStr(day) <= end; day.setDate(day.getDate() + 1)) {
            if (isWorkingDay(day)) days.push(toLocalDateStr(day));
          }
          if (!days.length) days.push(end);
          const cents = Math.floor(row.actualDuration * 100 + 1e-9);
          const shares = days.map((_, index) => Math.floor(cents / days.length) + (index < cents % days.length ? 1 : 0));
          const precise = Math.round(row.actualDuration * 100) / 100 === row.actualDuration;
          const hoursByDay = shares.map((value, index) => index === days.length - 1 && !precise
            ? row.actualDuration - shares.slice(0, -1).reduce((sum, cents) => sum + cents / 100, 0) : value / 100);
          days.forEach((date, dayIndex) => {
            const hours = hoursByDay[dayIndex];
            if (hours > 0) importedDailyLogs.push({ id: uuidv4(), taskId: task.id, date, hours,
              ...(task.resourceId ? { resourceId: task.resourceId } : {}) });
          });
          task.actualDuration = row.actualDuration;
        }
        const statusDate = task.status === "done" ? end : importDate;
        const existing = importedStatusLogs.find(log => log.taskId === task.id);
        if (existing) existing.date = statusDate;
        else if (task.status === "done" || row.quantityTotal !== undefined) {
          importedStatusLogs.push({ id: uuidv4(), taskId: task.id, date: statusDate,
            progress: task.progress, remainingDuration: task.remainingDuration! });
        }
        Object.assign(task, validateActualDateUpdates(task, {
          ...(row.actualStartDate ? { actualStartDate: row.actualStartDate } : {}),
          ...(task.status === "done" && row.actualEndDate ? { actualEndDate: row.actualEndDate } : {}),
        }, imported, importedDailyLogs, importedStatusLogs));
      });
      const parentIds = new Set(imported.map((task) => task.parentId));
      for (const task of imported) if (parentIds.has(task.id)) task.isExpanded = true;
      const tasks = mode === "replace" ? imported : [...current.tasks, ...imported];
      assertSchedulableDependencies(tasks);
      flushUndoSnapshot();
      endUndoGroup();
      // ここから await しない。取り込みと日程再計算を1回の Undo にまとめる。
      set({ tasks, resources,
        ...(importedDailyLogs.length && mode === "append" ? { dailyLogs: [...current.dailyLogs, ...importedDailyLogs] } : {}),
        ...(importedStatusLogs.length && mode === "append" ? { taskStatusLogs: [...current.taskStatusLogs, ...importedStatusLogs] } : {}),
        ...(mode === "replace" ? {
        dailyLogs: importedDailyLogs, taskStatusLogs: importedStatusLogs, countermeasures: [], nonTaskLogs: [], feverHistory: [],
        ganttSettings: { ...current.ganttSettings, collapsedTasks: [], selectedResources: [] },
      } : {}) }, { importedActualTaskIds: new Set(imported.filter((_, index) => rows[index].actualStartDate || rows[index].actualEndDate).map(task => task.id)) });
      importHistoryRevision += 1;
      get().recalculateSchedule(get().projectStartDate);
      const from = [...importedDailyLogs.map(log => log.date),
        ...importedStatusLogs.filter(log => log.date < importDate).map(log => log.date)].sort()[0];
      if (from && from <= importDate) {
        const state = get();
        const history = new Map(state.feverHistory.map(snapshot => [snapshot.date, snapshot]));
        const index = createFeverHistoryIndex(state);
        for (const day = parseLocalDate(from); toLocalDateStr(day) <= importDate; day.setDate(day.getDate() + 1)) {
          const date = toLocalDateStr(day);
          const snapshot = calculateFeverSnapshot(state, date, index);
          const existing = history.get(date);
          history.set(date, existing && mode === "append"
            ? { ...existing, ev: snapshot.ev, ac: snapshot.ac } : snapshot);
        }
        set({ feverHistory: [...history.values()].sort((a, b) => a.date.localeCompare(b.date)) });
      }
      get().saveData();
      flushUndoSnapshot();
      endUndoGroup();
    } finally {
      unsubscribe();
    }
  },

  addResource: (res) => {
    const newRes: Resource = {
      id: uuidv4(),
      globalUserId: res.globalUserId,
      name: res.name || "New Resource",
      capacity: res.capacity || 8,
      productivity: res.productivity || 1.0,
    };
    set((state) => ({ resources: [...state.resources, newRes] }));
    get().saveData();
  },

  updateResource: (id, updates) => {
    set((state) => ({
      resources: state.resources.map((r) =>
        r.id === id ? { ...r, ...updates } : r,
      ),
    }));
    get().saveData();
  },

  deleteResource: (id) => {
    set((state) => ({
      resources: state.resources.filter((r) => r.id !== id),
      nonTaskLogs: state.nonTaskLogs.filter(log => log.resourceId !== id),
      tasks: state.tasks.map((t) =>
        t.resourceId === id ? { ...t, resourceId: undefined } : t,
      ),
    }));
    get().saveData();
  },

  updateDailyLog: (taskId, date, hours, startTime, resourceId) => {
    set((state) => {
      // List view support: Clear all logs for this date/task and create one combined/new log
      const affectedLogs = state.dailyLogs.filter(
        (l) =>
          l.taskId === taskId &&
          l.date === date &&
          (resourceId === undefined || l.resourceId === resourceId),
      );
      const oldHours = affectedLogs.reduce((acc, l) => acc + l.hours, 0);
      const diffHours = hours - oldHours;

      const newLogs = state.dailyLogs.filter(
        (l) =>
          !(
            l.taskId === taskId &&
            l.date === date &&
            (resourceId === undefined || l.resourceId === resourceId)
          ),
      );
      if (hours > 0) {
        newLogs.push({
          id: uuidv4(),
          taskId,
          date,
          hours,
          startTime: startTime !== undefined ? startTime : 8,
          resourceId,
        });
      }

      // Update actualDuration on the task based on new logs
      const newTasks = state.tasks.map((t) => {
        if (t.id === taskId) {
          return computeTaskStatus(taskId, t, newLogs, state.taskStatusLogs);
        }
        return t;
      });
      return { dailyLogs: newLogs, tasks: newTasks };
    });
    get().recalculateSchedule(get().projectStartDate);
    get().saveData();
  },

  addDailyLog: (taskId, date, hours, startTime, resourceId) => {
    set((state) => {
      const newLogs = [
        ...state.dailyLogs,
        { id: uuidv4(), taskId, date, hours, startTime, resourceId },
      ];
      const newTasks = state.tasks.map((t) => {
        if (t.id === taskId) {
          return computeTaskStatus(taskId, t, newLogs, state.taskStatusLogs);
        }
        return t;
      });
      return { dailyLogs: newLogs, tasks: newTasks };
    });
    get().recalculateSchedule(get().projectStartDate);
    get().saveData();
  },

  updateDailyLogById: (logId, hours, startTime) => {
    set((state) => {
      const existingLog = state.dailyLogs.find((l) => l.id === logId);
      if (!existingLog) return state;
      const diffHours = hours - existingLog.hours;

      const newLogs = state.dailyLogs.map((l) =>
        l.id === logId ? { ...l, hours, startTime } : l,
      );
      const newTasks = state.tasks.map((t) => {
        if (t.id === existingLog.taskId) {
          return computeTaskStatus(
            existingLog.taskId,
            t,
            newLogs,
            state.taskStatusLogs,
          );
        }
        return t;
      });
      return { dailyLogs: newLogs, tasks: newTasks };
    });
    get().recalculateSchedule(get().projectStartDate);
    get().saveData();
  },

  removeDailyLogById: (logId) => {
    set((state) => {
      const existingLog = state.dailyLogs.find((l) => l.id === logId);
      if (!existingLog) return state;
      const diffHours = -existingLog.hours;

      const newLogs = state.dailyLogs.filter((l) => l.id !== logId);
      const newTasks = state.tasks.map((t) => {
        if (t.id === existingLog.taskId) {
          return computeTaskStatus(
            existingLog.taskId,
            t,
            newLogs,
            state.taskStatusLogs,
          );
        }
        return t;
      });
      return { dailyLogs: newLogs, tasks: newTasks };
    });
    get().recalculateSchedule(get().projectStartDate);
    get().saveData();
  },

  deleteDailyLog: (id) => {
    const taskId = get().dailyLogs.find(log => log.id === id)?.taskId;
    const hasQuantity = get().tasks.some(task => task.id === taskId && task.quantityTotal !== undefined);
    set((state) => ({
      dailyLogs: state.dailyLogs.filter((l) => l.id !== id),
    }));
    if (hasQuantity) get().recalculateSchedule(get().projectStartDate);
    get().saveData();
  },

  getOrCreateDailyScrumRecord: (date) => withoutUndoRecording(() => {
    const state = get();
    if (state.dailyScrumRecords[date]) {
      return state.dailyScrumRecords[date];
    }
    const parentIds = getParentTaskIds(state.tasks);
    // Auto-populate from schedule
    const newRecord: DailyScrumRecord = {
      date,
      resourcePlans: {},
      goals: {}
    };

    state.resources.forEach(r => {
      // Find tasks assigned to this resource that overlap with the given date
      const scheduledTasks = state.tasks.filter(t => {
        if (parentIds.has(t.id) || t.resourceId !== r.id || t.type === "project_buffer" || t.type === "feeding_buffer" || t.status === "done" || t.status === "on_hold") return false;
        const eStart = t.earlyStart || t.startDate;
        const eFinish = t.earlyFinish || t.endDate;
        if (!eStart || !eFinish) return false;
        const targetDateStr = date;
        const startStr = new Date(eStart).toLocaleDateString("en-CA");
        const finishStr = new Date(eFinish).toLocaleDateString("en-CA");
        return startStr <= targetDateStr && targetDateStr <= finishStr;
      });

      const blockedTasks = state.tasks.filter(t => !parentIds.has(t.id) && t.type === "regular" && t.resourceId === r.id && t.status === "on_hold");

      newRecord.resourcePlans[r.id] = {
        plannedTaskIds: scheduledTasks.map(t => t.id),
        blockedTaskIds: blockedTasks.map(t => t.id),
      };
    });

    set(s => ({
      dailyScrumRecords: { ...s.dailyScrumRecords, [date]: newRecord }
    }));
    get().saveData();
    return newRecord;
  }),

  syncDailyScrumRecord: (date, today) => withoutUndoRecording(() => {
    if (date < today) return;

    const state = get();
    const record = state.dailyScrumRecords[date];
    if (!record) return;

    const result = reconcileDailyScrumRecord(
      record,
      state.tasks,
      state.resources.map(resource => resource.id),
    );
    if (!result.changed) return;

    set(currentState => ({
      dailyScrumRecords: {
        ...currentState.dailyScrumRecords,
        [date]: result.record,
      },
    }));
    get().saveData();
  }),

  setDailyPlanTaskIds: (date, resourceId, planTaskIds) => {
    set(state => {
      const record = state.dailyScrumRecords[date] || get().getOrCreateDailyScrumRecord(date);
      return {
        dailyScrumRecords: {
          ...state.dailyScrumRecords,
          [date]: {
            ...record,
            resourcePlans: {
              ...record.resourcePlans,
              [resourceId]: {
                ...(record.resourcePlans[resourceId] ?? { plannedTaskIds: [], blockedTaskIds: [] }),
                planTaskIds
              }
            }
          }
        }
      };
    });
    get().saveData();
  },

  updateDailyScrumPlan: (date, resourceId, plannedTaskIds, blockedTaskIds) => {
    set(state => {
      const record = state.dailyScrumRecords[date] || get().getOrCreateDailyScrumRecord(date);
      return {
        dailyScrumRecords: {
          ...state.dailyScrumRecords,
          [date]: {
            ...record,
            resourcePlans: {
              ...record.resourcePlans,
              [resourceId]: {
                ...record.resourcePlans[resourceId],
                plannedTaskIds,
                blockedTaskIds
              }
            }
          }
        }
      };
    });
    get().saveData();
  },

  updateDailyScrumGoal: (date, resourceId, taskId, goal) => {
    set(state => {
      const record = state.dailyScrumRecords[date] || get().getOrCreateDailyScrumRecord(date);
      return {
        dailyScrumRecords: {
          ...state.dailyScrumRecords,
          [date]: {
            ...record,
            goals: { ...record.goals, [`${resourceId}-${taskId}`]: goal }
          }
        }
      };
    });
    get().saveData();
  },

  setNoWorkDay: (resourceId, date, noWork) => {
    set(state => {
      const previous = state.nonTaskLogs.find(log => log.resourceId === resourceId && log.date === date);
      const logs = state.nonTaskLogs.filter(log => log.resourceId !== resourceId || log.date !== date || (!noWork && !log.noWork));
      return { nonTaskLogs: noWork
        ? [...logs, { id: previous?.id ?? `nontask:${resourceId}:${date}`, resourceId, date, hours: 0, noWork: true as const }] : logs };
    });
    get().saveData();
  },

  setNonTaskHours: (resourceId, date, hours) => {
    // 人と日から決まる id にする。共同編集で2人が同じ日を別々に入れても、1件にまとまる。
    set(state => {
      const previous = state.nonTaskLogs.find(log => log.resourceId === resourceId && log.date === date);
      const logs = state.nonTaskLogs.filter(log => log.resourceId !== resourceId || log.date !== date);
      const rounded = hours !== null && Number.isFinite(hours) ? Math.round(hours * 100) / 100 : 0;
      return { nonTaskLogs: rounded > 0 && Number.isFinite(rounded)
        ? [...logs, { id: previous?.id ?? `nontask:${resourceId}:${date}`, resourceId, date, hours: rounded }] : logs };
    });
    get().saveData();
  },

  addCountermeasure: (input) => {
    const action = input.action.trim();
    if (!action) return;
    const item: Countermeasure = {
      id: uuidv4(), action, owner: input.owner.trim(), createdDate: input.createdDate,
      ...(input.taskId ? { taskId: input.taskId } : {}),
      ...(input.dueDate ? { dueDate: input.dueDate } : {}),
      ...(input.escalated === true ? { escalated: true } : {}),
    };
    set(state => ({ countermeasures: [...state.countermeasures, item] }));
    get().saveData();
  },

  setCountermeasureDone: (id, doneDate) => {
    set(state => ({ countermeasures: state.countermeasures.map(item => {
      if (item.id !== id) return item;
      const next = { ...item };
      if (doneDate) next.doneDate = doneDate; else delete next.doneDate;
      return next;
    }) }));
    get().saveData();
  },

  deleteCountermeasure: (id) => {
    set(state => ({ countermeasures: state.countermeasures.filter(item => item.id !== id) }));
    get().saveData();
  },

  setRemainingIncreaseReason: (taskId, date, reason) => {
    const text = reason?.trim();
    if (!get().taskStatusLogs.some(log => log.taskId === taskId && log.date === date)) return;
    // 記録だけを書き換える。残り時間・進捗・状態は導き直さない。
    set(state => ({ taskStatusLogs: state.taskStatusLogs.map(log => {
      if (log.taskId !== taskId || log.date !== date) return log;
      const next = { ...log };
      if (text) next.remainingIncreaseReason = text; else delete next.remainingIncreaseReason;
      return next;
    }) }));
    get().saveData();
  },

  addTaskIssue: (taskId, text) => {
    set(state => ({
      tasks: state.tasks.map(t => {
        if (t.id === taskId) {
          const issues = t.issues || [];
          return {
            ...t,
            issues: [...issues, {
              id: Math.random().toString(36).substr(2, 9),
              text,
              status: "active",
              createdAt: new Date().toISOString()
            }]
          };
        }
        return t;
      })
    }));
    get().saveData();
  },

  resolveTaskIssue: (taskId, issueId) => {
    set(state => ({
      tasks: state.tasks.map(t => {
        if (t.id === taskId) {
          return {
            ...t,
            issues: (t.issues || []).map(iss =>
              iss.id === issueId ? { ...iss, status: "resolved" } : iss
            )
          };
        }
        return t;
      })
    }));
    get().saveData();
  },

  setTaskOnHoldReason: (taskId, reason) => {
    set((state) => ({
      tasks: state.tasks.map((t) =>
        t.id === taskId ? { ...t, onHoldReason: reason } : t
      ),
    }));
    get().saveData();
  },

  toggleTaskFocus: (taskId, isFocus) => {
    set((state) => ({
      tasks: state.tasks.map((t) =>
        t.id === taskId ? { ...t, isTodayFocus: isFocus } : t
      ),
    }));
    get().saveData();
  },

  addTaskComment: (taskId, text) => {
    const comment = { id: crypto.randomUUID(), text, createdAt: new Date().toISOString() };
    set((state) => ({
      tasks: state.tasks.map((t) =>
        t.id === taskId ? { ...t, comments: [...(t.comments || []), comment] } : t
      ),
    }));
    get().saveData();
  },

  removeTaskComment: (taskId, commentId) => {
    set((state) => ({
      tasks: state.tasks.map((t) =>
        t.id === taskId ? { ...t, comments: (t.comments || []).filter(c => c.id !== commentId) } : t
      ),
    }));
    get().saveData();
  },

  updateTaskStatusLog: (taskId, date, progress, remainingDuration) => {
    set((state) => {
      const existingIdx = state.taskStatusLogs.findIndex(
        (l) => l.taskId === taskId && l.date === date,
      );
      const newLogs = [...state.taskStatusLogs];
      if (existingIdx >= 0) {
        newLogs[existingIdx] = {
          ...newLogs[existingIdx],
          progress,
          remainingDuration,
        };
      } else {
        newLogs.push({
          id: uuidv4(),
          taskId,
          date,
          progress,
          remainingDuration,
        });
      }

      let newTasks = state.tasks.map((t) => {
        if (t.id === taskId) {
          return computeTaskStatus(taskId, t.quantityTotal !== undefined ? { ...t, remainingOverridden: true } : t, state.dailyLogs, newLogs);
        }
        return t;
      });
      return { taskStatusLogs: newLogs, tasks: newTasks };
    }, { taskId, remainingSpecified: true });
    get().recalculateSchedule(get().projectStartDate);
    // Trigger snapshot for the updated date
    get().recordFeverSnapshot(false, date);
  },

  setActiveView: (view) => {
    set({ activeView: view });
    get().saveUserPreferences({ activeView: view });
  },
  setGanttSettings: (settings) => {
    set((state) => ({
      ganttSettings: { ...state.ganttSettings, ...settings },
    }));
    get().saveUserPreferences();
    get().saveData();
  },

  recordFeverSnapshot: (skipSave = false, targetDateStr?: string) => withoutUndoRecording(() => {
    const state = get();

    const dateStr = targetDateStr ?? toLocalDateStr(new Date());
    const snapshot = calculateFeverSnapshot(state, dateStr);
    const history = new Map(state.feverHistory.map(item => [item.date, item]));
    history.set(dateStr, snapshot);
    set({ feverHistory: [...history.values()] });
    if (!skipSave) get().saveData();
  }),

  autoSchedule: (options) => {
    // 初回CPM計算の前に、前回実行の結果を完全に捨てる。
    // resourcePredecessors を残すと古い資源依存を辿ってしまい、
    // manualStartDate/manualEndDate を残すと recalculateSchedule が前回の配置を
    // 起点に読むため slack が変わり、実行のたびに配置が入れ替わって収束しない。
    set((state) => ({
      tasks: state.tasks.map((t) => ({
        ...t,
        manualStartDate: undefined,
        manualEndDate: undefined,
        drivingPredecessorId: undefined,
        resourcePredecessors: [],
      })),
    }));
    // 初回に現在の依存関係からCPM計算（slackの算出等）を実施
    get().recalculateSchedule(get().projectStartDate);

    set((state) => ({
      tasks: levelResources(
        {
          tasks: state.tasks,
          resources: state.resources,
          projectStartDate: state.projectStartDate,
          workingHoursPerDay: state.workingHoursPerDay,
          bufferConfig: get().bufferConfig,
        },
        options,
      ),
    }));
    // 割り当て後にもう一度全体スケジュールを計算して保存
    get().recalculateSchedule(get().projectStartDate);
    get().saveData();
  },

  recalculateSchedule: (projectStartDate) => {
    const state = get();
    let tasks: Task[];
    try {
      tasks = calculateSchedule({
        tasks: state.tasks,
        resources: state.resources,
        projectStartDate,
        workingHoursPerDay: state.workingHoursPerDay,
        bufferConfig: state.bufferConfig,
      });
    } catch (error) {
      // 循環する先行関係を含む既存データでも、読み込みや操作を止めずに原因を伝える。
      notify({
        tone: "error",
        message: "スケジュールを再計算できません",
        detail: describeError(error),
      });
      return;
    }
    // 親の見積は子から導出するため、親自身の印は保存しない。数値計算は変更しない。
    set({ tasks: removeParentEstimateFlags(tasks) });
  },
  });
});


useStore.subscribe((state, prev) => {
  if (state.currentProjectId !== prev.currentProjectId) {
    clearUndoHistory();
    return;
  }
  if (undoSuppressionDepth > 0 || !undoKeys.some(key => state[key] !== prev[key])) return;
  if (pendingUndoSnapshot) return;
  // set → 再計算、同期ループでの貼り付けを1回の操作として扱う。
  const snapshot = structuredClone(pickUndoSnapshot(prev));
  pendingUndoSnapshot = snapshot;
  queueMicrotask(() => {
    if (pendingUndoSnapshot === snapshot) flushUndoSnapshot();
  });
});

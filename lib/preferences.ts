import { v4 as uuidv4 } from "uuid";

export type PreferenceView =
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

export interface PreferenceColumn {
  id: string;
  label: string;
  width: number;
  visible: boolean;
}

export interface UserPreferences {
  activeView: PreferenceView;
  ganttSettings: {
    viewMode: "wbs" | "resource";
    columns: PreferenceColumn[];
    collapsedTasks: string[];
    selectedResources: string[];
  };
  expandedTaskIds: string[];
}

export const defaultPreferences: UserPreferences = {
  activeView: "dashboard",
  ganttSettings: {
    viewMode: "wbs",
    columns: [],
    collapsedTasks: [],
    selectedResources: [],
  },
  expandedTaskIds: [],
};

export const preferenceKey = (userId: string, projectId: string) =>
  `ccpm_preferences_${userId}_${projectId}`;

export const loadPreferences = (
  storage: Storage,
  userId: string,
  projectId: string,
  fallback: UserPreferences = defaultPreferences,
): UserPreferences => {
  const value = storage.getItem(preferenceKey(userId, projectId));
  if (!value) return fallback;

  try {
    const parsed = JSON.parse(value) as Partial<UserPreferences>;
    return {
      activeView: parsed.activeView ?? fallback.activeView,
      ganttSettings: {
        ...fallback.ganttSettings,
        ...parsed.ganttSettings,
        columns: parsed.ganttSettings?.columns ?? fallback.ganttSettings.columns,
        collapsedTasks:
          parsed.ganttSettings?.collapsedTasks ??
          fallback.ganttSettings.collapsedTasks,
        selectedResources:
          parsed.ganttSettings?.selectedResources ??
          fallback.ganttSettings.selectedResources,
      },
      expandedTaskIds: parsed.expandedTaskIds ?? fallback.expandedTaskIds,
    };
  } catch {
    return fallback;
  }
};

export const savePreferences = (
  storage: Storage,
  userId: string,
  projectId: string,
  preferences: UserPreferences,
) => {
  storage.setItem(
    preferenceKey(userId, projectId),
    JSON.stringify(preferences),
  );
};

export const getOrCreateDeviceId = (
  storage: Storage,
  createId: () => string = uuidv4,
): string => {
  const existing = storage.getItem("ccpm_device_id");
  if (existing) return existing;
  const created = createId();
  storage.setItem("ccpm_device_id", created);
  return created;
};

export const SIDEBAR_OPEN_KEY = "ccpm_sidebar_open";

export const loadSidebarOpen = (
  storage: Storage,
  fallback = true,
): boolean => {
  try {
    const value = storage.getItem(SIDEBAR_OPEN_KEY);
    if (value === "true") return true;
    if (value === "false") return false;
    return fallback;
  } catch {
    return fallback;
  }
};

export const saveSidebarOpen = (storage: Storage, open: boolean): void => {
  try {
    storage.setItem(SIDEBAR_OPEN_KEY, open ? "true" : "false");
  } catch {
    // ストレージが利用できない環境では、現在の表示状態だけを維持する。
  }
};

export const resolveResourceId = <
  T extends { id: string; globalUserId?: string },
>(
  resources: T[],
  globalUserId: string,
): string | null =>
  resources.find((resource) => resource.globalUserId === globalUserId)?.id ??
  null;

// プロジェクトの保存形式や既存の設定JSONは変えず、端末上の表示設定として保持する。
const todayResourceKey = (userId: string, projectId: string) =>
  `${preferenceKey(userId, projectId)}_today_resource`;

export const loadTodayResourceId = (storage: Storage, userId: string, projectId: string): string | null => {
  try {
    return storage.getItem(todayResourceKey(userId, projectId));
  } catch {
    return null;
  }
};

export const saveTodayResourceId = (storage: Storage, userId: string, projectId: string, resourceId: string): void => {
  try {
    storage.setItem(todayResourceKey(userId, projectId), resourceId);
  } catch {
    // ストレージが使えない場合も、現在のセッションの選択は維持する。
  }
};

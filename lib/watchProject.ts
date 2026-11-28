import type { BufferConfig, Countermeasure, DailyLog, Resource, Task, TaskStatusLog } from "./types.ts";
import { resolveFeverZone, type FeverZoneThresholds } from "./feverZone.ts";
import { getFeverMetricsAtDate } from "./scheduling/feverMetrics.ts";
import { calculateSchedule } from "./scheduling/cpm.ts";
import { toLocalDateStr } from "./todayTasks.ts";
import { buildWatchStatus, recentWorkingDates, WATCH_RULES } from "./watchStatus.ts";
import { applyProjectOperations } from "./collaboration/shared-change.ts";
import { selectSnapshot } from "./collaboration/snapshots.ts";
import { isCollaborativeAdapter } from "./storage/collaborative-types.ts";
import type { PersistenceAdapter } from "./storage/types.ts";

export interface WatchProject {
  tasks: Task[];
  resources: Resource[];
  dailyLogs: DailyLog[];
  taskStatusLogs: TaskStatusLog[];
  countermeasures: Countermeasure[];
  projectStartDate: Date;
  workingHoursPerDay: number;
  bufferConfig: BufferConfig;
  feverZones: FeverZoneThresholds;
}

const record = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);
const number = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const strings = (value: unknown): value is string[] => Array.isArray(value) && value.every(item => typeof item === "string");
const dateValue = (value: unknown): Date | null => {
  if (!(typeof value === "string" || typeof value === "number" || value instanceof Date)) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
};

const taskDateKeys = ["startDate", "endDate", "earlyStart", "earlyFinish", "lateStart", "lateFinish", "manualStartDate", "manualEndDate",
  "baselineEarlyStart", "baselineEarlyFinish", "baselineEndOfFeedingBuffer"] as const;

const hydrateTask = (value: unknown): Task | null => {
  // 古い保存データには進捗・状態・種類・先行の無い作業がありうる。ストアはそれも読むので、
  // ここでも既定値で補う。計算できなくなる id・時間の欠けと、形の違う値だけを弾く。
  if (!record(value) || typeof value.id !== "string" || !number(value.duration)
    || (value.progress != null && !number(value.progress))
    || (value.predecessors != null && !strings(value.predecessors))
    || (value.status != null && !["todo", "in_progress", "on_hold", "done"].includes(String(value.status)))
    || (value.type != null && !["regular", "project_buffer", "feeding_buffer"].includes(String(value.type)))
    || (value.resourcePredecessors != null && !strings(value.resourcePredecessors))) return null;
  const task: Record<string, unknown> = { ...value, name: typeof value.name === "string" ? value.name : "",
    progress: value.progress ?? 0, status: value.status ?? "todo", type: value.type ?? "regular",
    predecessors: value.predecessors ?? [], resourcePredecessors: value.resourcePredecessors ?? [] };
  for (const key of taskDateKeys) {
    const date = value[key] ? dateValue(value[key]) : undefined;
    if (date === null) return null;
    task[key] = date;
  }
  // 必須フィールドと日付を検証した保存データ。その他の任意フィールドはそのまま保つ。
  return task as unknown as Task;
};

const resource = (value: unknown): value is Resource => record(value) && typeof value.id === "string" && typeof value.name === "string" && number(value.capacity);
const logBase = (value: unknown): value is Record<string, unknown> => record(value) && typeof value.id === "string" && typeof value.taskId === "string" && typeof value.date === "string";
const dailyLog = (value: unknown): value is DailyLog => logBase(value) && number(value.hours);
const statusLog = (value: unknown): value is TaskStatusLog => logBase(value) && number(value.progress) && number(value.remainingDuration);
const countermeasure = (value: unknown): value is Countermeasure => record(value) && typeof value.id === "string" && typeof value.action === "string"
  && typeof value.owner === "string" && typeof value.createdDate === "string";
const optionalArray = <T>(value: unknown, guard: (item: unknown) => item is T): T[] | null => {
  if (value == null) return [];
  return Array.isArray(value) && value.every(guard) ? value : null;
};

// collaborative-file-adapter の loadProject が選ぶスナップショットと同じ版。
const SNAPSHOT_SCHEMA_VERSION = 2;

/**
 * 開いていないプロジェクトの保存データを、読むだけで取り出す。
 * 共同編集の保存先では、loadProject が返すのはスナップショットまでで、そのあとの変更は
 * 変更ログにある。開いたときと同じように変更ログを適用しないと、ほかの人が保存した
 * 「上に相談する」や進捗を見落とす。書き込みはしない。
 */
export const loadWatchProjectData = async (adapter: PersistenceAdapter, id: string): Promise<unknown> => {
  if (!isCollaborativeAdapter(adapter)) return adapter.loadProject(id);
  // 適用するのは、選んだスナップショットのリビジョンより後の変更だけ。変更ログは一部だけ
  // 回収されることがあり、最初から読み直すと、残っている古い変更がスナップショットの新しい値を
  // 上書きしてしまう。スナップショットが無い（移行前の）データは、保存データに全部を適用する。
  const snapshot = selectSnapshot(await adapter.listSnapshots(id), id, SNAPSHOT_SCHEMA_VERSION);
  const data: unknown = snapshot ? snapshot.data : await adapter.loadProject(id);
  if (!record(data)) return data;
  const operations = await adapter.readOperations({ kind: "project", projectId: id }, snapshot?.revision ?? {});
  return operations.length ? applyProjectOperations(data, operations).data : data;
};

export const hydrateWatchProject = (data: unknown): WatchProject | null => {
  if (!record(data) || !Array.isArray(data.tasks)) return null;
  const projectStartDate = dateValue(data.projectStartDate);
  if (!projectStartDate) return null;
  const tasks = data.tasks.map(hydrateTask);
  if (tasks.some(task => task === null)) return null;
  const resources = optionalArray(data.resources, resource);
  const dailyLogs = optionalArray(data.dailyLogs, dailyLog);
  const taskStatusLogs = optionalArray(data.taskStatusLogs, statusLog);
  const countermeasures = optionalArray(data.countermeasures, countermeasure);
  if (!resources || !dailyLogs || !taskStatusLogs || !countermeasures) return null;
  let bufferConfig: BufferConfig = { type: "ratio", ratio: 50, hours: 80, endDate: null, feedingBufferRatio: 50, feedingBufferMode: "task" };
  if (data.bufferConfig) {
    const config = data.bufferConfig;
    if (!record(config) || (config.type !== "ratio" && config.type !== "hours" && config.type !== "endDate")
      || !number(config.ratio) || !number(config.hours)) return null;
    const endDate = config.endDate ? dateValue(config.endDate) : null;
    const feedingBufferRatio = config.feedingBufferRatio || 50;
    const feedingBufferMode = config.feedingBufferMode || "task";
    if ((config.endDate && !endDate) || !number(feedingBufferRatio) || (feedingBufferMode !== "task" && feedingBufferMode !== "edge")) return null;
    bufferConfig = { type: config.type, ratio: config.ratio, hours: config.hours, endDate, feedingBufferRatio, feedingBufferMode };
  }
  const zones = data.feverZones || { startRed: 10, startYellow: 5, endRed: 80, endYellow: 60 };
  if (!record(zones) || !number(zones.startRed) || !number(zones.startYellow) || !number(zones.endRed) || !number(zones.endYellow)) return null;
  const workingHoursPerDay = data.workingHoursPerDay || 6;
  if (!number(workingHoursPerDay) || workingHoursPerDay <= 0) return null;
  return { tasks: tasks.filter((task): task is Task => task !== null), resources, dailyLogs, taskStatusLogs, countermeasures,
    projectStartDate, workingHoursPerDay, bufferConfig,
    feverZones: { startRed: zones.startRed, startYellow: zones.startYellow, endRed: zones.endRed, endYellow: zones.endYellow } };
};

export const buildProjectWatch = (project: WatchProject, date: string) => {
  const start = toLocalDateStr(project.projectStartDate);
  const days = recentWorkingDates(date, WATCH_RULES.historyDays).filter(day => day >= start);
  // 開始直後の休日にも、いまの信号を表示する。
  const signals = (days.length ? days : [date]).map(day => {
    const fever = getFeverMetricsAtDate(project, project.dailyLogs, project.taskStatusLogs, day);
    return { date: day, zone: resolveFeverZone({ ccProgress: fever.ccProgress, bufferConsumption: fever.bufferConsumption, thresholds: project.feverZones }) };
  });
  return buildWatchStatus({ ...project, date, signals });
};

/**
 * 保存データから読んだ（開いていない）プロジェクトの集計。
 * 共同編集の変更ログは earlyFinish や isCritical などの計算結果を運ばないので、残り時間や
 * 先行関係が変わっていても、保存データの計算結果は古いままになる。開いたときにストアが
 * 行うのと同じ再計算を、保存データの projectStartDate で、読むだけで行ってから集計する。
 * 先行関係が循環していれば例外を投げる。
 */
export const buildSavedProjectWatch = (project: WatchProject, date: string) =>
  buildProjectWatch({ ...project, tasks: calculateSchedule(project) }, date);

export type ProjectWatchStatus = ReturnType<typeof buildProjectWatch>;
export interface WatchRow { id: string; name: string; status: ProjectWatchStatus | null; state: "ready" | "loading" | "error" | "empty" }

export const sortWatchRows = <T extends WatchRow>(rows: readonly T[]): T[] => {
  const color = { danger: 0, warning: 1, safe: 2 };
  return [...rows].sort((a, b) => Number(a.state === "error") - Number(b.state === "error")
    || Number(Boolean(b.status?.needsAttention)) - Number(Boolean(a.status?.needsAttention))
    || (b.status?.reasons.length ?? 0) - (a.status?.reasons.length ?? 0)
    || (a.status?.currentZone ? color[a.status.currentZone] : 3) - (b.status?.currentZone ? color[b.status.currentZone] : 3)
    || a.name.localeCompare(b.name, "ja"));
};

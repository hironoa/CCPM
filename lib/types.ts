/**
 * ドメインの型定義。
 *
 * `lib/scheduling/` から参照するため store.ts から切り出した。ここに store.ts を
 * import してはならない。循環参照になる。
 *
 * 既存の import を壊さないよう、`lib/store.ts` はこれらを再 export している。
 * `SaveState` / `SaveFailure` / `State` はストア固有の関心事なので移していない。
 */
import type { RevisionVector } from "./collaboration/types.ts";

export type TaskStatus = "todo" | "in_progress" | "on_hold" | "done";
export type TaskType = "regular" | "project_buffer" | "feeding_buffer";

export interface TaskIssue {
  id: string;
  text: string;
  status: "active" | "resolved";
  createdAt: string;
}

export interface Task {
  id: string;
  name: string;
  duration: number; // in hours (not days)
  quantityTotal?: number;
  quantityUnit?: string;
  quantityDone?: number;
  /** true のとき仮見積もり。省略は見積もり済み。 */
  isUnestimated?: boolean;
  status: TaskStatus;
  type: TaskType;
  predecessors: string[]; // task ids
  /** autoSchedule が生成する資源都合の依存。論理依存と混ぜない。 */
  resourcePredecessors?: string[];
  resourceId?: string;
  progress: number; // 0 to 100
  onHoldReason?: string;
  isTodayFocus?: boolean;
  comments?: { id: string; text: string; createdAt: string }[];
  issues?: TaskIssue[];
  /** 手入力による実績日付の上書き。自動値はログから導く。 */
  actualStartDate?: string;
  actualEndDate?: string;
  actualDuration?: number; // 実績工数
  remainingDuration?: number; // 残り工数
  /** 件数管理中に利用者が残り時間を明示的に指定した。省略は件数から導出。 */
  remainingOverridden?: boolean;
  originalEstimate?: number; // 自動計画前の元の見積もり(CCPMの安全余裕算出用)
  originalBufferDuration?: number; // Project buffer total hours (for UI)
  parentId?: string; // For nested WBS
  isExpanded?: boolean;
  manualStartDate?: Date; // 手動配置用オフセット
  manualEndDate?: Date; // 手動配置用の終了日
  position?: { x: number; y: number }; // PERT図での明示的な座標
  // Calculated fields
  startDate?: Date;
  endDate?: Date;
  earlyStart?: Date;
  earlyFinish?: Date;
  lateStart?: Date;
  lateFinish?: Date;
  /** プロジェクトの稼働日単位の余裕。土日・祝日は含めない。 */
  slack?: number;
  isCritical?: boolean;
  /**
   * 開始日を決めた先行タスク。資源均し後は通常のスケジュール再計算でも更新する導出値。
   * プロジェクト開始に張り付いている場合は null。
   */
  drivingPredecessorId?: string | null;
  /**
   * 遅れが無かった場合の予定。実績ではなく task.duration から算出する。
   * EVM の PV（出来高計画値）が参照する。
   * recalculateSchedule のたびに lib/scheduling/cpm.ts が再計算するため、
   * 利用者が取得するスナップショットではない。
   */
  baselineEarlyStart?: Date;
  baselineEarlyFinish?: Date;
  /** 合流バッファの終端。同じく毎回再計算される導出値。 */
  baselineEndOfFeedingBuffer?: Date;
  calculatedFeedingBuffer?: number;
}

export const getTaskPredecessorIds = (
  task: Pick<Task, "predecessors" | "resourcePredecessors">,
) => [...task.predecessors, ...(task.resourcePredecessors ?? [])];

export interface NonTaskLog {
  noWork?: true;
  id: string;
  resourceId: string;
  date: string; // YYYY-MM-DD
  hours: number;
}

export interface Resource {
  monthlyHourLimit?: number;
  id: string;
  globalUserId?: string;
  name: string;
  capacity: number; // 1日あたりの稼働時間。同時実行できるタスク数の上限ではない
  productivity?: number; // >1 means higher productivity, completing 1h standard work in <1h
  role?: string;
}

export interface BufferConfig {
  type: "ratio" | "hours" | "endDate";
  ratio: number;
  hours: number;
  endDate: Date | null;
  feedingBufferRatio: number; // 自動配置時の%
  feedingBufferMode: "task" | "edge"; // 案1か案2か
}

export interface DailyLog {
  id: string;
  taskId: string;
  date: string; // YYYY-MM-DD
  hours: number;
  startTime?: number; // Added for schedule view
  resourceId?: string; // Who logged the hours
}

export interface TaskStatusLog {
  quantityDone?: number;
  id: string;
  taskId: string;
  date: string;
  progress: number;
  remainingDuration: number;
  /** 残りが前の日より増えたときに、担当者が選んだ理由。朝会で読む。 */
  remainingIncreaseReason?: string;
}

/** 朝会で決めた対策。誰が・何を・いつまでに、と済んだ日を残す。日付は YYYY-MM-DD。 */
export interface Countermeasure {
  /** 上に相談するときだけ true を持つ。 */
  escalated?: boolean;
  id: string;
  /** 対策の対象の作業。作業に結びつかない対策では省略。 */
  taskId?: string;
  action: string;
  owner: string;
  dueDate?: string;
  /** 決めた日。翌日以降の朝会の最初に「済んだか」を確かめる。 */
  createdDate: string;
  /** 済んだ日。省略はまだ済んでいない。 */
  doneDate?: string;
}

export interface DailyScrumRecord {
  date: string; // YYYY-MM-DD
  resourcePlans: Record<string, {
    // 担当者が決めたその日の予定。選び直したときだけ変わり、状態変更では動かない。未定義はまだ決めていない。
    planTaskIds?: string[];
    plannedTaskIds: string[];
    blockedTaskIds: string[];
  }>;
  goals: Record<string, string>; // taskId -> goal string for this specific day
}

export interface ColumnDef {
  id: string;
  label: string;
  width: number;
  visible: boolean;
}

export interface ProjectVersion {
  id: string;
  timestamp: string;
  author: string;
  message: string;
  data: any;
  /** 利用者が明示的に残すと決めた版。件数上限による自動削除の対象外になる。 */
  pinned?: boolean;
  operationIds?: string[];
  revision?: RevisionVector;
}

export interface ProjectInfo {
  id: string;
  name: string;
}

export interface GlobalUser {
  id: string;
  name: string;
  role?: string;
  defaultCapacity?: number;
}

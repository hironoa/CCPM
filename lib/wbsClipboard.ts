import { roundWorkHours } from "./workHoursMath.ts";
import { isValidActualDate } from "./actualDates.ts";
import { TASK_STATUS_LABEL } from "./taskStatus.ts";
import type { Task, TaskStatus } from "./types.ts";

interface AssigneeResource {
  id: string;
  name: string;
}

const taskStatusByLabel = new Map<string, TaskStatus>(
  (Object.keys(TASK_STATUS_LABEL) as TaskStatus[]).map((status) => [
    TASK_STATUS_LABEL[status],
    status,
  ]),
);

export const resolveAssigneePaste = (
  value: string,
  resources: AssigneeResource[],
): string | undefined | null => {
  if (value === "" || value === "未割当") return undefined;
  return resources.find((resource) => resource.name === value)?.id ?? null;
};

export const resolveStatusPaste = (value: string): TaskStatus | null =>
  taskStatusByLabel.get(value.trim()) ?? null;

export const resolveProgressForStatus = (
  status: TaskStatus,
  currentProgress: number,
): number => {
  if (status === "done") return 100;
  if (status === "todo") return 0;
  if (status === "on_hold") return currentProgress;
  return currentProgress === 100 || currentProgress === 0
    ? 50
    : currentProgress;
};

/** Deleteで空にできる列だけの更新を作る。 */
export const getWbsClearUpdates = (
  columns: readonly string[],
  task: Pick<Task, "duration" | "actualDuration"> & Partial<Pick<Task, "type" | "status">>,
  overrides: Partial<Pick<Task, "duration" | "actualDuration">> = {},
): Partial<Task> => {
  const updates: Partial<Task> = {};
  for (const column of columns) {
    switch (column) {
      case "quantity": Object.assign(updates, { quantityTotal: undefined, quantityUnit: undefined, quantityDone: undefined }); break;
      case "predecessors": updates.predecessors = []; break;
      case "assignee": updates.resourceId = undefined; break;
      case "startDate": updates.manualStartDate = undefined; break;
      case "endDate": updates.manualEndDate = undefined; break;
      case "actualStartDate": if (!task.type || task.type === "regular") updates.actualStartDate = undefined; break;
      case "actualEndDate": if ((!task.type || task.type === "regular") && task.status === "done") updates.actualEndDate = undefined; break;
      // 未設定は状態ログと食い違うため、既定値の数値へ戻す。
      case "remainingDuration": updates.remainingDuration = Math.max(0, roundWorkHours((overrides.duration ?? task.duration) - (overrides.actualDuration ?? task.actualDuration ?? 0))); break;
    }
  }
  return updates;
};

/** 通常貼り付けの空行は元の行番号を保って省く。範囲への単一値貼り付けは空値も写す。 */
export const buildWbsPasteCells = (
  text: string,
  startRow: number,
  startCol: number,
  selection?: { top: number; bottom: number; left: number; right: number } | null,
  preserveEmptyRows = false,
): { cells: { row: number; col: number; value: string }[]; allowNewRows: boolean } => {
  const rows = text.split("\n").map((row) => row.split("\t"));
  const last = rows.at(-1);
  if (last?.length === 1 && last[0] === "") rows.pop();

  const cells: { row: number; col: number; value: string }[] = [];
  if (rows.length === 1 && rows[0].length === 1 && selection &&
    (selection.bottom > selection.top || selection.right > selection.left)) {
    for (let row = selection.top; row <= selection.bottom; row++) {
      for (let col = selection.left; col <= selection.right; col++) cells.push({ row, col, value: rows[0][0] });
    }
    return { cells, allowNewRows: false };
  }

  rows.forEach((cols, rowIndex) => {
    if (!preserveEmptyRows && (cols.length === 0 || (cols.length === 1 && cols[0].trim() === ""))) return;
    cols.forEach((value, colIndex) => cells.push({ row: startRow + rowIndex, col: startCol + colIndex, value }));
  });
  return { cells, allowNewRows: true };
};

/** 行内は進捗→状態→通常列→実績日付の順で解決し、表示列順に依存させない。 */
export const applyWbsCellValues = (
  cells: readonly { column: string; value: string }[],
  parse: (column: string, value: string) => void,
): void => {
  const priority = (column: string) => column === "progress" ? 0 : column === "status" ? 1
    : column === "actualStartDate" || column === "actualEndDate" ? 3 : 2;
  for (const cell of [...cells].sort((a, b) => priority(a.column) - priority(b.column))) {
    parse(cell.column, cell.value.trim());
  }
};

/** 状態と実績日付の貼り付け。実績終了は同じ行で解決済みの進捗で判定する。 */
export const parseWbsStatusAndActualDate = (
  column: string, value: string, updates: Partial<Task>, task?: Task, isParent = false,
): void => {
  if (column === "progress") {
    if (Number.isFinite(Number(value)) && Number(value) >= 0 && Number(value) <= 100) updates.progress = Number(value);
  } else if (column === "status") {
    const status = resolveStatusPaste(value);
    if (status !== null) {
      updates.status = status;
      updates.progress = resolveProgressForStatus(status, updates.progress ?? task?.progress ?? 0);
    }
  } else if (column === "actualStartDate" || column === "actualEndDate") {
    const done = updates.progress !== undefined ? updates.progress === 100 : (updates.status ?? task?.status) === "done";
    if ((task?.type ?? updates.type) !== "regular" || isParent || column === "actualEndDate" && !done) return;
    if (value === "") updates[column] = undefined;
    else if (isValidActualDate(value)) updates[column] = value;
  }
};

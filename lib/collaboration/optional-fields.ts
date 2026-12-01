import { QUANTITY_FIELDS } from "../quantityProgress.ts";

/** undefined が JSON で消える省略可能なタスク項目。削除は null で運ぶ。 */
export const OPTIONAL_TASK_FIELDS = ["actualStartDate", "actualEndDate", "isUnestimated", "remainingOverridden", ...QUANTITY_FIELDS] as const;

export const optionalFieldsForEntity = (entityType: string): readonly string[] =>
  entityType === "task" ? OPTIONAL_TASK_FIELDS
    : entityType === "taskStatusLog" ? ["quantityDone", "remainingIncreaseReason"]
    : entityType === "nonTaskLog" ? ["noWork"]
    : entityType === "resource" ? ["monthlyHourLimit"]
    : entityType === "countermeasure" ? ["taskId", "dueDate", "doneDate", "escalated"] : [];

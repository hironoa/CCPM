import type { CollaborationOperation } from "./types.ts";

export const editingFieldKey = (
  entityType: string,
  entityId: string,
  field: string,
) => `${entityType}:${entityId}:${field}`;

export function partitionRemoteOperations(
  operations: CollaborationOperation[],
  editingFields: Set<string>,
) {
  const immediate: CollaborationOperation[] = [];
  const deferred: CollaborationOperation[] = [];
  for (const operation of operations) {
    const touchesEditingField = Object.keys(operation.changes).some((field) =>
      editingFields.has(
        editingFieldKey(operation.entityType, operation.entityId, field),
      ),
    );
    (touchesEditingField ? deferred : immediate).push(operation);
  }
  return { immediate, deferred };
}

const WBS_FIELDS: Record<string, string[]> = {
  name: ["name"],
  quantity: ["quantityTotal", "quantityUnit", "quantityDone"],
  duration: ["duration", "isUnestimated"],
  actualDuration: ["actualDuration"],
  remainingDuration: ["remainingDuration"],
  predecessors: ["predecessors"],
  assignee: ["resourceId"],
  actualStartDate: ["actualStartDate"],
  actualEndDate: ["actualEndDate"],
  startDate: ["manualStartDate"],
  endDate: ["manualEndDate"],
  progress: ["progress", "status"],
  status: ["status"],
};

const GANTT_FIELDS: Record<string, string[]> = {
  name: ["name"],
  startDate: ["manualStartDate"],
  endDate: ["manualEndDate"],
  resource: ["resourceId"],
  progress: ["progress", "status"],
  remaining: ["remainingDuration"],
};

export const taskFieldsForEditor = (
  surface: "wbs" | "gantt",
  columnId: string,
) => [...((surface === "wbs" ? WBS_FIELDS : GANTT_FIELDS)[columnId] ?? [])];

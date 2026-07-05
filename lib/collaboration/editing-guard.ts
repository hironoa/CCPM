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

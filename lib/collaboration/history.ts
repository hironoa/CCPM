import { createOperation, createUpdateOperation, type OperationContext } from "./operation-factory.ts";
import type { CollaborationOperation, RevisionVector } from "./types.ts";

export interface CollaborativeVersion<T = unknown> {
  id: string;
  timestamp: string;
  author: string;
  message: string;
  data: T;
  operationIds: string[];
  revision: RevisionVector;
}

export function appendCollaborativeVersion<T>(
  versions: CollaborativeVersion<T>[],
  version: CollaborativeVersion<T>,
) {
  const known = new Set(versions.flatMap((item) => item.operationIds));
  if (version.operationIds.every((id) => known.has(id))) return versions;
  return [...versions, version]
    .sort((left, right) => {
      const leftRevision = Object.values(left.revision).reduce((sum, value) => sum + value, 0);
      const rightRevision = Object.values(right.revision).reduce((sum, value) => sum + value, 0);
      return leftRevision - rightRevision || left.operationIds.join().localeCompare(right.operationIds.join());
    })
    .slice(-50);
}

export function createRestoreOperations(
  context: OperationContext,
  entityType: string,
  current: Record<string, Record<string, unknown>>,
  restored: Record<string, Record<string, unknown>>,
): CollaborationOperation[] {
  const ids = new Set([...Object.keys(current), ...Object.keys(restored)]);
  let sequence = context.deviceSequence;
  const operations: CollaborationOperation[] = [];
  for (const id of Array.from(ids).sort()) {
    const operationContext = { ...context, deviceSequence: sequence++, operationId: `${context.operationId ?? "restore"}:${id}` };
    if (!current[id] && restored[id]) operations.push(createOperation(operationContext, entityType, id, "create", restored[id]));
    else if (current[id] && !restored[id]) operations.push(createOperation(operationContext, entityType, id, "delete", {}));
    else if (current[id] && restored[id]) {
      const operation = createUpdateOperation(operationContext, entityType, id, current[id], restored[id]);
      if (Object.keys(operation.changes).length > 0) operations.push(operation);
    }
  }
  return operations;
}

import { OPTIONAL_TASK_FIELDS } from "./optional-fields.ts";
import type {
  CollaborationOperation,
  CollaborationScope,
  OperationAction,
  RevisionVector,
} from "./types.ts";

export interface OperationContext {
  actorId: string;
  deviceId: string;
  deviceSequence: number;
  revision: RevisionVector;
  scope: CollaborationScope;
  now?: string;
  operationId?: string;
  generation?: number;
}

const EXCLUDED_FIELDS = new Set([
  "isExpanded", "isCritical", "criticalPath", "earlyStart", "earlyFinish",
  "lateStart", "lateFinish", "totalFloat", "ganttSettings",
]);
const SET_FIELDS = new Set([
  "predecessors",
  "resourcePredecessors",
  "resourceIds",
]);

const equal = (left: unknown, right: unknown) =>
  JSON.stringify(left) === JSON.stringify(right);

const setDelta = (before: unknown, after: unknown) => {
  const oldValues = new Set(Array.isArray(before) ? before.filter((value): value is string => typeof value === "string") : []);
  const newValues = new Set(Array.isArray(after) ? after.filter((value): value is string => typeof value === "string") : []);
  return {
    add: Array.from(newValues).filter((value) => !oldValues.has(value)).sort(),
    remove: Array.from(oldValues).filter((value) => !newValues.has(value)).sort(),
  };
};

export function createOperation(
  context: OperationContext,
  entityType: string,
  entityId: string,
  action: OperationAction,
  changes: Record<string, unknown>,
): CollaborationOperation {
  return {
    operationId: context.operationId ?? crypto.randomUUID(),
    scope: context.scope,
    actorId: context.actorId,
    deviceId: context.deviceId,
    deviceSequence: context.deviceSequence,
    baseRevision: { ...context.revision },
    entityType,
    entityId,
    action,
    changes,
    createdAt: context.now ?? new Date().toISOString(),
    generation: context.generation,
  };
}

export function createUpdateOperation(
  context: OperationContext,
  entityType: string,
  entityId: string,
  before: Record<string, unknown>,
  after: Record<string, unknown>,
) {
  const changes: Record<string, unknown> = {};
  for (const [field, value] of Object.entries(after)) {
    if (EXCLUDED_FIELDS.has(field) || equal(before[field], value)) continue;
    changes[field] = SET_FIELDS.has(field) ? setDelta(before[field], value) : value;
  }
  if (entityType === "task") for (const field of OPTIONAL_TASK_FIELDS) {
    if (before[field] !== undefined && (after[field] === undefined || field === "isUnestimated" && after[field] !== true)) changes[field] = null;
  }
  return createOperation(context, entityType, entityId, "update", changes);
}

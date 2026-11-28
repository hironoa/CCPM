import { OPTIONAL_TASK_FIELDS } from "./optional-fields.ts";
import { compareRevision, mergeRevisions, revisionIncludes } from "./revision.ts";
import type {
  CollaborationOperation,
  FieldConflict,
  RevisionVector,
} from "./types.ts";

export type CollaborationData = Record<
  string,
  Record<string, Record<string, unknown>>
>;

export interface MergeResult<T extends CollaborationData> {
  data: T;
  revision: RevisionVector;
  appliedOperationIds: Set<string>;
  conflicts: FieldConflict[];
}

interface FieldWrite {
  operation: CollaborationOperation;
  value: unknown;
  revision: RevisionVector;
}

const operationRevision = (operation: CollaborationOperation): RevisionVector =>
  mergeRevisions(operation.baseRevision, {
    [operation.deviceId]: operation.deviceSequence,
  });

const isSetDelta = (value: unknown): value is { add: string[]; remove: string[] } => {
  if (!value || typeof value !== "object") return false;
  const candidate = value as { add?: unknown; remove?: unknown };
  return (
    Array.isArray(candidate.add) &&
    candidate.add.every((item) => typeof item === "string") &&
    Array.isArray(candidate.remove) &&
    candidate.remove.every((item) => typeof item === "string")
  );
};

const isAppendField = (field: string, value: unknown): value is Array<Record<string, unknown>> =>
  (field === "comments" || field === "dailyReports") && Array.isArray(value);

const appendUniqueById = (current: unknown, additions: Array<Record<string, unknown>>) => {
  const existing = Array.isArray(current) ? [...current] : [];
  const ids = new Set(
    existing
      .map((item) => (item && typeof item === "object" ? (item as { id?: unknown }).id : undefined))
      .filter((id): id is string => typeof id === "string"),
  );
  for (const addition of additions) {
    const id = typeof addition.id === "string" ? addition.id : undefined;
    if (!id || !ids.has(id)) {
      existing.push(addition);
      if (id) ids.add(id);
    }
  }
  return existing;
};

const applySetDelta = (current: unknown, delta: { add: string[]; remove: string[] }) => {
  const values = new Set(Array.isArray(current) ? current.filter((item): item is string => typeof item === "string") : []);
  delta.remove.forEach((item) => values.delete(item));
  delta.add.forEach((item) => values.add(item));
  return Array.from(values).sort();
};

export function applyOperations<T extends CollaborationData>(
  baseData: T,
  operations: CollaborationOperation[],
): MergeResult<T> {
  const data = structuredClone(baseData) as CollaborationData;
  const appliedOperationIds = new Set<string>();
  const conflicts = new Map<string, FieldConflict>();
  const fieldWrites = new Map<string, FieldWrite>();
  const tombstones = new Map<string, RevisionVector>();
  let revision: RevisionVector = {};

  const ordered = [...operations].sort(
    (left, right) =>
      left.deviceSequence - right.deviceSequence ||
      left.operationId.localeCompare(right.operationId),
  );

  for (const operation of ordered) {
    if (appliedOperationIds.has(operation.operationId)) continue;
    appliedOperationIds.add(operation.operationId);
    const nextRevision = operationRevision(operation);
    revision = mergeRevisions(revision, nextRevision);
    const entityKey = `${operation.entityType}:${operation.entityId}`;

    if (operation.action === "delete") {
      tombstones.set(entityKey, nextRevision);
      if (data[operation.entityType]) delete data[operation.entityType][operation.entityId];
      continue;
    }

    const tombstone = tombstones.get(entityKey);
    if (tombstone && !revisionIncludes(operation.baseRevision, tombstone)) continue;

    const entities = (data[operation.entityType] ??= {});
    const entity = (entities[operation.entityId] ??= {});

    for (const [field, value] of Object.entries(operation.changes)) {
      if (isAppendField(field, value)) {
        entity[field] = appendUniqueById(entity[field], value);
        continue;
      }
      if (isSetDelta(value)) {
        entity[field] = applySetDelta(entity[field], value);
        continue;
      }

      const fieldKey = `${entityKey}:${field}`;
      const previous = fieldWrites.get(fieldKey);
      const revisionOrder = previous
        ? compareRevision(nextRevision, previous.revision)
        : null;
      if (revisionOrder === "before") continue;
      if (previous && revisionOrder === "concurrent") {
        const candidates = [
          {
            operationId: previous.operation.operationId,
            value: previous.value,
            actorId: previous.operation.actorId,
            deviceId: previous.operation.deviceId,
            createdAt: previous.operation.createdAt,
          },
          {
            operationId: operation.operationId,
            value,
            actorId: operation.actorId,
            deviceId: operation.deviceId,
            createdAt: operation.createdAt,
          },
        ].sort((left, right) => left.operationId.localeCompare(right.operationId));
        const conflictId = `${fieldKey}:${candidates.map((item) => item.operationId).join(":")}`;
        const provisionalValue = candidates[0].value;
        conflicts.set(fieldKey, {
          conflictId,
          entityType: operation.entityType,
          entityId: operation.entityId,
          field,
          operationIds: candidates.map((item) => item.operationId),
          candidates,
          provisionalValue,
          resolutionGeneration: Math.max(
            previous.operation.generation ?? 0,
            operation.generation ?? 0,
          ),
        });
        entity[field] = provisionalValue;
      } else {
        entity[field] = value;
        if (operation.action === "resolve") conflicts.delete(fieldKey);
      }
      if (operation.entityType === "task" && OPTIONAL_TASK_FIELDS.some(key => key === field)
        && (entity[field] == null || field === "isUnestimated" && entity[field] !== true)) {
        delete entity[field];
      }
      fieldWrites.set(fieldKey, { operation, value, revision: nextRevision });
    }
  }

  return {
    data: data as T,
    revision,
    appliedOperationIds,
    conflicts: Array.from(conflicts.values()),
  };
}

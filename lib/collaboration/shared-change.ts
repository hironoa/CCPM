import type { PersistenceAdapter } from "../storage/types.ts";
import { isCollaborativeAdapter } from "../storage/collaborative-types.ts";
import { createOperation, createUpdateOperation } from "./operation-factory.ts";
import { applyOperations, type CollaborationData } from "./merge.ts";
import type { OperationOutbox } from "./outbox.ts";
import type {
  CollaborationOperation,
  FieldConflict,
  OperationAction,
  RevisionVector,
} from "./types.ts";

type SharedRecord = Record<string, unknown>;

export interface ProjectChangeContext {
  actorId: string;
  deviceId: string;
  nextSequence(): number;
  revision: RevisionVector;
  projectId: string;
  now?: string;
  generation?: number;
}

const COLLECTIONS: Array<{ field: string; entityType: string; key: string }> = [
  { field: "tasks", entityType: "task", key: "id" },
  { field: "resources", entityType: "resource", key: "id" },
  { field: "dailyLogs", entityType: "dailyLog", key: "id" },
  { field: "taskStatusLogs", entityType: "taskStatusLog", key: "id" },
  { field: "countermeasures", entityType: "countermeasure", key: "id" },
  { field: "nonTaskLogs", entityType: "nonTaskLog", key: "id" },
  { field: "feverHistory", entityType: "feverSnapshot", key: "date" },
];

const recordsByKey = (value: unknown, key: string) => {
  const result = new Map<string, SharedRecord>();
  if (!Array.isArray(value)) return result;
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const record = item as SharedRecord;
    const id = record[key];
    if (typeof id === "string") result.set(id, record);
  }
  return result;
};

const operationContext = (
  context: ProjectChangeContext,
  sequence: number,
) => ({
  actorId: context.actorId,
  deviceId: context.deviceId,
  deviceSequence: sequence,
  revision: context.revision,
  scope: { kind: "project" as const, projectId: context.projectId },
  now: context.now,
  generation: context.generation,
});

export function diffProjectData(
  context: ProjectChangeContext,
  before: SharedRecord,
  after: SharedRecord,
): CollaborationOperation[] {
  const operations: CollaborationOperation[] = [];

  for (const collection of COLLECTIONS) {
    const oldRecords = recordsByKey(before[collection.field], collection.key);
    const newRecords = recordsByKey(after[collection.field], collection.key);
    const ids = new Set([...Array.from(oldRecords.keys()), ...Array.from(newRecords.keys())]);
    for (const id of Array.from(ids).sort()) {
      const previous = oldRecords.get(id);
      const current = newRecords.get(id);
      const sequence = context.nextSequence();
      const opContext = operationContext(context, sequence);
      if (!previous && current) {
        operations.push(createOperation(opContext, collection.entityType, id, "create", current));
      } else if (previous && !current) {
        operations.push(createOperation(opContext, collection.entityType, id, "delete", {}));
      } else if (previous && current) {
        const operation = createUpdateOperation(opContext, collection.entityType, id, previous, current);
        if (Object.keys(operation.changes).length > 0) operations.push(operation);
      }
    }
  }

  const collectionFields = new Set(COLLECTIONS.map((item) => item.field));
  const beforeSettings = Object.fromEntries(
    Object.entries(before).filter(([field]) => !collectionFields.has(field) && field !== "versions"),
  );
  const afterSettings = Object.fromEntries(
    Object.entries(after).filter(([field]) => !collectionFields.has(field) && field !== "versions"),
  );
  const settingsOperation = createUpdateOperation(
    operationContext(context, context.nextSequence()),
    "projectSettings",
    context.projectId,
    beforeSettings,
    afterSettings,
  );
  if (Object.keys(settingsOperation.changes).length > 0) operations.push(settingsOperation);

  return operations;
}

export async function commitProjectChange(input: {
  adapter: PersistenceAdapter;
  outbox: OperationOutbox;
  context: ProjectChangeContext;
  projectName: string;
  before: SharedRecord;
  after: SharedRecord;
}) {
  if (!isCollaborativeAdapter(input.adapter)) {
    await input.adapter.saveProject(
      input.context.projectId,
      input.projectName,
      input.after,
    );
    return [];
  }
  const operations = diffProjectData(input.context, input.before, input.after);
  await Promise.all(operations.map((operation) => input.outbox.enqueue(operation)));
  return operations;
}

export async function commitWorkspaceChange(input: {
  adapter: PersistenceAdapter;
  outbox: OperationOutbox;
  actorId: string;
  deviceId: string;
  deviceSequence: number;
  revision: RevisionVector;
  entityType: "project" | "globalUser";
  entityId: string;
  action: OperationAction;
  changes: SharedRecord;
}) {
  if (!isCollaborativeAdapter(input.adapter)) return null;
  const operation = createOperation(
    {
      actorId: input.actorId,
      deviceId: input.deviceId,
      deviceSequence: input.deviceSequence,
      revision: input.revision,
      scope: { kind: "workspace" },
    },
    input.entityType,
    input.entityId,
    input.action,
    input.changes,
  );
  await input.outbox.enqueue(operation);
  return operation;
}

export function createConflictResolutionOperation(input: {
  conflict: FieldConflict;
  selectedOperationId: string;
  context: ProjectChangeContext;
}) {
  const selected = input.conflict.candidates.find(
    (candidate) => candidate.operationId === input.selectedOperationId,
  );
  if (!selected) throw new Error("選択した競合候補が見つかりません。");
  return {
    ...createOperation(
      operationContext(input.context, input.context.nextSequence()),
      input.conflict.entityType,
      input.conflict.entityId,
      "resolve",
      { [input.conflict.field]: selected.value },
    ),
    generation: input.conflict.resolutionGeneration + 1,
  };
}

export function applyProjectOperations(
  payload: SharedRecord,
  operations: CollaborationOperation[],
) {
  const normalized: CollaborationData = { projectSettings: {} };
  for (const collection of COLLECTIONS) {
    normalized[collection.entityType] = {};
    for (const [id, record] of Array.from(
      recordsByKey(payload[collection.field], collection.key).entries(),
    )) {
      normalized[collection.entityType][id] = record;
    }
  }
  const settingsEntityId =
    operations.find((operation) => operation.entityType === "projectSettings")
      ?.entityId ?? "project";
  normalized.projectSettings[settingsEntityId] = Object.fromEntries(
    Object.entries(payload).filter(
      ([field]) => !COLLECTIONS.some((collection) => collection.field === field),
    ),
  );

  const merged = applyOperations(normalized, operations);
  const data: SharedRecord = {
    ...payload,
    ...(merged.data.projectSettings?.[settingsEntityId] ?? {}),
  };
  for (const collection of COLLECTIONS) {
    data[collection.field] = Object.values(
      merged.data[collection.entityType] ?? {},
    );
  }
  return { ...merged, data };
}

export function applyWorkspaceOperations(
  workspace: {
    projects: Array<{ id: string }>;
    globalUsers: Array<{ id: string }>;
  },
  operations: CollaborationOperation[],
) {
  const normalized: CollaborationData = { project: {}, globalUser: {} };
  workspace.projects.forEach((project) => {
    if (typeof project.id === "string") {
      normalized.project[project.id] = { ...project };
    }
  });
  workspace.globalUsers.forEach((user) => {
    if (typeof user.id === "string") normalized.globalUser[user.id] = { ...user };
  });
  const merged = applyOperations(normalized, operations);
  const withIds = (records: Record<string, SharedRecord>) =>
    Object.entries(records).map(([id, record]) => ({ id, ...record }));
  return {
    ...merged,
    data: {
      projects: withIds(merged.data.project ?? {}),
      globalUsers: withIds(merged.data.globalUser ?? {}),
    },
  };
}

import type { CollaborationOperation, CollaborationScope } from "./types.ts";

const DATABASE_NAME = "ccpm-collaboration";
const STORE_NAME = "outbox";

export interface OutboxRecord {
  operation: CollaborationOperation;
  scopeKey: string;
  status: "pending" | "sent";
}

export interface OutboxDatabase {
  put(record: OutboxRecord): Promise<void>;
  list(scopeKey: string): Promise<OutboxRecord[]>;
  markSent(operationId: string): Promise<void>;
  deleteGeneration(scopeKey: string, generation: number): Promise<number>;
}

export interface OperationOutbox {
  enqueue(operation: CollaborationOperation): Promise<void>;
  listPending(scope: CollaborationScope): Promise<CollaborationOperation[]>;
  markSent(operationId: string): Promise<void>;
  discardGeneration(scope: CollaborationScope, generation: number): Promise<number>;
}

export const collaborationScopeKey = (scope: CollaborationScope) =>
  scope.kind === "workspace" ? "workspace" : `project:${scope.projectId}`;

export const partitionPendingByGeneration = (
  operations: CollaborationOperation[],
  currentGeneration: number,
) => ({
  stale: operations.filter(
    (operation) => (operation.generation ?? 0) < currentGeneration,
  ),
  sendable: operations.filter(
    (operation) => (operation.generation ?? 0) >= currentGeneration,
  ),
});

export const createOutboxAuditJson = (
  scope: CollaborationScope,
  operations: CollaborationOperation[],
  exportedAt = new Date().toISOString(),
) => JSON.stringify({
  schemaVersion: 1,
  exportedAt,
  scope,
  operations,
}, null, 2);

const requestResult = <T>(request: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

const openDatabase = (): Promise<IDBDatabase> =>
  new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, 1);
    request.onupgradeneeded = () => {
      const store = request.result.createObjectStore(STORE_NAME, {
        keyPath: "operation.operationId",
      });
      store.createIndex("scopeKey", "scopeKey");
      store.createIndex("status", "status");
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

const withStore = async <T>(
  mode: IDBTransactionMode,
  work: (store: IDBObjectStore) => Promise<T>,
): Promise<T> => {
  const database = await openDatabase();
  try {
    return await work(database.transaction(STORE_NAME, mode).objectStore(STORE_NAME));
  } finally {
    database.close();
  }
};

const browserDatabase: OutboxDatabase = {
  put: (record) => withStore("readwrite", async (store) => {
    await requestResult(store.put(record));
  }),
  list: (scopeKey) => withStore("readonly", (store) =>
    requestResult(store.index("scopeKey").getAll(scopeKey)),
  ),
  markSent: (operationId) => withStore("readwrite", async (store) => {
    const record = await requestResult<OutboxRecord | undefined>(store.get(operationId));
    if (record) await requestResult(store.put({ ...record, status: "sent" }));
  }),
  deleteGeneration: (scopeKey, generation) => withStore("readwrite", async (store) => {
    const records = await requestResult<OutboxRecord[]>(store.index("scopeKey").getAll(scopeKey));
    const targets = records.filter((record) => (record.operation.generation ?? 0) === generation);
    await Promise.all(targets.map((record) => requestResult(store.delete(record.operation.operationId))));
    return targets.length;
  }),
};

export const createOperationOutbox = (
  database: OutboxDatabase = browserDatabase,
): OperationOutbox => ({
  enqueue: (operation) => database.put({
    operation,
    scopeKey: collaborationScopeKey(operation.scope),
    status: "pending",
  }),
  listPending: async (scope) =>
    (await database.list(collaborationScopeKey(scope)))
      .filter((record) => record.status === "pending")
      .map((record) => record.operation)
      .sort((left, right) => left.deviceSequence - right.deviceSequence || left.operationId.localeCompare(right.operationId)),
  markSent: (operationId) => database.markSent(operationId),
  discardGeneration: (scope, generation) =>
    database.deleteGeneration(collaborationScopeKey(scope), generation),
});

export const operationOutbox = createOperationOutbox();

export async function flushPendingOperations(
  outbox: OperationOutbox,
  scope: CollaborationScope,
  append: (operations: CollaborationOperation[]) => Promise<void>,
): Promise<number> {
  const pending = await outbox.listPending(scope);
  if (pending.length === 0) return 0;
  await append(pending);
  await Promise.all(pending.map((operation) => outbox.markSent(operation.operationId)));
  return pending.length;
}

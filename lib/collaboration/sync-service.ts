import type { CollaborativePersistenceAdapter } from "../storage/collaborative-types.ts";
import { flushPendingOperations, operationOutbox, type OperationOutbox } from "./outbox.ts";
import { mergeRevisions } from "./revision.ts";
import type {
  CollaborationOperation,
  CollaborationScope,
  FieldConflict,
  RevisionVector,
} from "./types.ts";

export type SyncStatus = "idle" | "syncing" | "synced" | "delayed" | "offline";

export interface SyncServiceCallbacks {
  onOperations(operations: CollaborationOperation[]): void;
  onStatus(status: SyncStatus): void;
  onConflicts(conflicts: FieldConflict[]): void;
  getProjectSnapshotData?(): unknown;
}

export interface TimerPort {
  setInterval(callback: () => void, ms: number): unknown;
  clearInterval(id: unknown): void;
}

const browserTimers: TimerPort = {
  setInterval: (callback, ms) => globalThis.setInterval(callback, ms),
  clearInterval: (id) => globalThis.clearInterval(id as ReturnType<typeof setInterval>),
};

const keyOf = (scope: CollaborationScope) =>
  scope.kind === "workspace" ? "workspace" : `project:${scope.projectId}`;

export class WorkspaceSyncService {
  private readonly revisions = new Map<string, RevisionVector>();
  private readonly inFlight = new Map<string, Promise<void>>();
  private timers: unknown[] = [];
  private readonly adapter: CollaborativePersistenceAdapter;
  private readonly callbacks: SyncServiceCallbacks;
  private readonly outbox: OperationOutbox;
  private readonly timerPort: TimerPort;

  constructor(
    adapter: CollaborativePersistenceAdapter,
    callbacks: SyncServiceCallbacks,
    outbox: OperationOutbox = operationOutbox,
    timerPort: TimerPort = browserTimers,
  ) {
    this.adapter = adapter;
    this.callbacks = callbacks;
    this.outbox = outbox;
    this.timerPort = timerPort;
  }

  start(projectId: string) {
    this.stop();
    const projectScope: CollaborationScope = { kind: "project", projectId };
    const workspaceScope: CollaborationScope = { kind: "workspace" };
    this.timers = [
      this.timerPort.setInterval(() => { void this.syncNow(projectScope).catch(() => undefined); }, 1000),
      this.timerPort.setInterval(() => { void this.syncNow(workspaceScope).catch(() => undefined); }, 3000),
    ];
    void this.syncNow(projectScope).catch(() => undefined);
    void this.syncNow(workspaceScope).catch(() => undefined);
  }

  stop() {
    this.timers.forEach((timer) => this.timerPort.clearInterval(timer));
    this.timers = [];
  }

  syncNow(scope: CollaborationScope): Promise<void> {
    const key = keyOf(scope);
    const current = this.inFlight.get(key);
    if (current) return current;
    const work = this.performSync(scope).finally(() => this.inFlight.delete(key));
    this.inFlight.set(key, work);
    return work;
  }

  private async performSync(scope: CollaborationScope) {
    const key = keyOf(scope);
    this.callbacks.onStatus("syncing");
    try {
      await this.flushOutbox(scope);
      const from = this.revisions.get(key) ?? {};
      const operations = await this.adapter.readOperations(scope, from);
      if (operations.length > 0) this.callbacks.onOperations(operations);
      const operationRevisions = operations.map((operation) => ({
        ...operation.baseRevision,
        [operation.deviceId]: operation.deviceSequence,
      }));
      const heads = await this.adapter.listHeads(scope);
      this.revisions.set(
        key,
        mergeRevisions(from, ...operationRevisions, ...heads.map((head) => head.revision)),
      );
      if (scope.kind === "project" && this.callbacks.getProjectSnapshotData) {
        const serializedBytes = new TextEncoder().encode(
          JSON.stringify(operations),
        ).byteLength;
        if (operations.length >= 100 || serializedBytes >= 256 * 1024) {
          const snapshots = await this.adapter.listSnapshots(scope.projectId);
          const syncGeneration =
            Math.max(0, ...snapshots.map((snapshot) => snapshot.syncGeneration)) + 1;
          await this.adapter.writeSnapshot({
            snapshotId: `${Date.now()}-${crypto.randomUUID()}`,
            projectId: scope.projectId,
            schemaVersion: 2,
            syncGeneration,
            revision: this.revisions.get(key) ?? {},
            appliedOperationIds: operations.map((operation) => operation.operationId),
            data: this.callbacks.getProjectSnapshotData(),
            createdAt: new Date().toISOString(),
          });
          await this.adapter.pruneSnapshots?.(scope.projectId, 3);
        }
      }
      this.callbacks.onStatus("synced");
    } catch (error) {
      const offline = typeof navigator !== "undefined" && navigator.onLine === false;
      this.callbacks.onStatus(offline ? "offline" : "delayed");
      throw error;
    }
  }

  async flushOutbox(scope: CollaborationScope) {
    return flushPendingOperations(this.outbox, scope, async (operations) => {
      await this.adapter.appendOperations(scope, operations);
    });
  }
}

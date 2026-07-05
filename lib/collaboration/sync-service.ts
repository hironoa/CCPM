import type { CollaborativePersistenceAdapter } from "../storage/collaborative-types.ts";
import {
  operationOutbox,
  partitionPendingByGeneration,
  type OperationOutbox,
} from "./outbox.ts";
import { mergeRevisions } from "./revision.ts";
import type {
  CollaborationOperation,
  CollaborationScope,
  FieldConflict,
  RevisionVector,
} from "./types.ts";
import { nextPollDelay } from "./sync-policy.ts";

export type SyncStatus = "idle" | "syncing" | "synced" | "delayed" | "offline";

export interface SyncServiceCallbacks {
  onOperations(operations: CollaborationOperation[]): void;
  onStatus(status: SyncStatus): void;
  onConflicts(conflicts: FieldConflict[]): void;
  getProjectSnapshotData?(): unknown;
  onStaleOutbox?(operations: CollaborationOperation[]): void;
  onSnapshotGeneration?(projectId: string, generation: number): void;
}

export interface TimerPort {
  setInterval(callback: () => void, ms: number): unknown;
  clearInterval(id: unknown): void;
}

const browserTimers: TimerPort = {
  setInterval: (callback, ms) => globalThis.setInterval(callback, ms),
  clearInterval: (id) => globalThis.clearInterval(id as ReturnType<typeof setInterval>),
};

export interface SyncEnvironment {
  now(): number;
  isHidden(): boolean;
}

const browserEnvironment: SyncEnvironment = {
  now: () => Date.now(),
  isHidden: () => typeof document !== "undefined" && document.hidden,
};

const keyOf = (scope: CollaborationScope) =>
  scope.kind === "workspace" ? "workspace" : `project:${scope.projectId}`;

export class WorkspaceSyncService {
  private readonly revisions = new Map<string, RevisionVector>();
  private readonly inFlight = new Map<string, Promise<void>>();
  private timers: unknown[] = [];
  private readonly lastPollAt = new Map<string, number>();
  private readonly failures = new Map<string, number>();
  private readonly adapter: CollaborativePersistenceAdapter;
  private readonly callbacks: SyncServiceCallbacks;
  private readonly outbox: OperationOutbox;
  private readonly timerPort: TimerPort;
  private readonly environment: SyncEnvironment;

  constructor(
    adapter: CollaborativePersistenceAdapter,
    callbacks: SyncServiceCallbacks,
    outbox: OperationOutbox = operationOutbox,
    timerPort: TimerPort = browserTimers,
    environment: SyncEnvironment = browserEnvironment,
  ) {
    this.adapter = adapter;
    this.callbacks = callbacks;
    this.outbox = outbox;
    this.timerPort = timerPort;
    this.environment = environment;
  }

  start(projectId: string) {
    this.stop();
    const projectScope: CollaborationScope = { kind: "project", projectId };
    const workspaceScope: CollaborationScope = { kind: "workspace" };
    this.timers = [
      this.timerPort.setInterval(() => { void this.poll(projectScope, 1000); }, 1000),
      this.timerPort.setInterval(() => { void this.poll(workspaceScope, 3000); }, 3000),
    ];
    void this.poll(projectScope, 1000, true);
    void this.poll(workspaceScope, 3000, true);
  }

  stop() {
    this.timers.forEach((timer) => this.timerPort.clearInterval(timer));
    this.timers = [];
  }

  async syncOnFocus(projectId: string) {
    await Promise.all([
      this.syncNow({ kind: "project", projectId }),
      this.syncNow({ kind: "workspace" }),
    ]);
  }

  private async poll(
    scope: CollaborationScope,
    baseDelayMs: number,
    force = false,
  ) {
    const key = keyOf(scope);
    const now = this.environment.now();
    const delay = nextPollDelay(baseDelayMs, {
      hidden: this.environment.isHidden(),
      failures: this.failures.get(key) ?? 0,
    });
    if (!force && now - (this.lastPollAt.get(key) ?? 0) < delay) return;
    this.lastPollAt.set(key, now);
    try {
      await this.syncNow(scope);
      this.failures.set(key, 0);
    } catch {
      this.failures.set(key, (this.failures.get(key) ?? 0) + 1);
    }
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
          this.callbacks.onSnapshotGeneration?.(scope.projectId, syncGeneration);
          await this.adapter.pruneSnapshots?.(scope.projectId, 3);
          const pending = await this.outbox.listPending(scope);
          await this.adapter.collectProjectLogs?.(scope.projectId, {
            hasLocalPendingOutbox: pending.length > 0,
            now: new Date(),
          });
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
    const pending = await this.outbox.listPending(scope);
    if (pending.length === 0) return 0;
    const currentGeneration =
      scope.kind === "project"
        ? await this.adapter.getSyncGeneration?.(scope.projectId) ?? 0
        : 0;
    const { stale, sendable } = partitionPendingByGeneration(
      pending,
      currentGeneration,
    );
    if (stale.length > 0) this.callbacks.onStaleOutbox?.(stale);
    if (sendable.length === 0) return 0;
    await this.adapter.appendOperations(scope, sendable);
    await Promise.all(
      sendable.map((operation) => this.outbox.markSent(operation.operationId)),
    );
    return sendable.length;
  }
}

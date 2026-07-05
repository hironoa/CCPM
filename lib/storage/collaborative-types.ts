import type {
  CollaborationOperation,
  CollaborationScope,
  DeviceHead,
  ProjectSnapshot,
  RevisionVector,
} from "../collaboration/types.ts";
import type { PersistenceAdapter } from "./types";
import type { MigrationPlan, MigrationResult } from "../collaboration/migration.ts";

export interface CollaborativePersistenceAdapter extends PersistenceAdapter {
  readonly supportsCollaboration: true;
  listHeads(scope: CollaborationScope): Promise<DeviceHead[]>;
  readOperations(
    scope: CollaborationScope,
    from: RevisionVector,
  ): Promise<CollaborationOperation[]>;
  appendOperations(
    scope: CollaborationScope,
    operations: CollaborationOperation[],
  ): Promise<DeviceHead>;
  listSnapshots(projectId: string): Promise<ProjectSnapshot[]>;
  writeSnapshot(snapshot: ProjectSnapshot): Promise<void>;
  pruneSnapshots?(projectId: string, keep: number): Promise<number>;
  planLegacyMigration?(projectId: string): Promise<MigrationPlan | null>;
  executeLegacyMigration?(plan: MigrationPlan): Promise<MigrationResult>;
  collectProjectLogs?(
    projectId: string,
    input: { hasLocalPendingOutbox: boolean; now: Date },
  ): Promise<number>;
  getSyncGeneration?(projectId: string): Promise<number>;
}

export const isCollaborativeAdapter = (
  adapter: PersistenceAdapter,
): adapter is CollaborativePersistenceAdapter =>
  "supportsCollaboration" in adapter &&
  (adapter as { supportsCollaboration?: unknown }).supportsCollaboration === true;

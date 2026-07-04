import type {
  CollaborationOperation,
  CollaborationScope,
  DeviceHead,
  ProjectSnapshot,
  RevisionVector,
} from "../collaboration/types.ts";
import type { PersistenceAdapter } from "./types";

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
}

export const isCollaborativeAdapter = (
  adapter: PersistenceAdapter,
): adapter is CollaborativePersistenceAdapter =>
  "supportsCollaboration" in adapter &&
  (adapter as { supportsCollaboration?: unknown }).supportsCollaboration === true;

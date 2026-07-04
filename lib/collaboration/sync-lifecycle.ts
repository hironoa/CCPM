import { isCollaborativeAdapter } from "../storage/collaborative-types.ts";
import type { CollaborativePersistenceAdapter } from "../storage/collaborative-types.ts";
import type { PersistenceAdapter } from "../storage/types.ts";
import type { WorkspaceSyncService } from "./sync-service.ts";

export interface SyncLifecycleService {
  start(projectId: string): void;
  stop(): void;
}

export function startWorkspaceSync<T extends SyncLifecycleService>(
  adapter: PersistenceAdapter,
  projectId: string | null,
  createService: (adapter: CollaborativePersistenceAdapter) => T,
): T | null {
  if (!projectId || !isCollaborativeAdapter(adapter)) return null;
  const service = createService(adapter);
  service.start(projectId);
  return service;
}

export type ActiveWorkspaceSyncService = WorkspaceSyncService;

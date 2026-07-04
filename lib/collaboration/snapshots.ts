import { compareRevision } from "./revision.ts";
import type { ProjectSnapshot } from "./types.ts";

const isValidSnapshot = <T>(
  snapshot: ProjectSnapshot<T>,
  projectId: string,
  schemaVersion: number,
) =>
  snapshot.projectId === projectId &&
  snapshot.schemaVersion === schemaVersion &&
  typeof snapshot.snapshotId === "string" &&
  snapshot.snapshotId.length > 0 &&
  snapshot.data !== null &&
  snapshot.data !== undefined &&
  Array.isArray(snapshot.appliedOperationIds) &&
  snapshot.revision !== null &&
  typeof snapshot.revision === "object";

const logicalRevision = (snapshot: ProjectSnapshot) =>
  snapshot.logicalRevision ??
  Object.values(snapshot.revision).reduce((total, value) => total + value, 0);

export function selectSnapshot<T>(
  candidates: ProjectSnapshot<T>[],
  projectId: string,
  schemaVersion: number,
): ProjectSnapshot<T> | null {
  const valid = candidates.filter((candidate) =>
    isValidSnapshot(candidate, projectId, schemaVersion),
  );
  const maximal = valid.filter(
    (candidate, index) =>
      !valid.some(
        (other, otherIndex) =>
          index !== otherIndex &&
          compareRevision(other.revision, candidate.revision) === "after",
      ),
  );

  return (
    [...maximal].sort(
      (left, right) =>
        right.appliedOperationIds.length - left.appliedOperationIds.length ||
        logicalRevision(right) - logicalRevision(left) ||
        left.snapshotId.localeCompare(right.snapshotId),
    )[0] ?? null
  );
}

export interface ProjectGcContext {
  includedByVerifiedSnapshot: boolean;
  reproducedByNewerSnapshot: boolean;
  ageDays: number;
  hasLocalPendingOutbox: boolean;
}

export const canCollectProjectLog = (input: ProjectGcContext): boolean =>
  input.includedByVerifiedSnapshot &&
  input.reproducedByNewerSnapshot &&
  input.ageDays >= 90 &&
  !input.hasLocalPendingOutbox;

export interface WorkspaceGcContext extends ProjectGcContext {
  workspaceMetaIncluded: boolean;
  globalUsersIncluded: boolean;
  deletedProjectLogsCollected: boolean;
}

export const canCollectWorkspaceLog = (input: WorkspaceGcContext): boolean =>
  canCollectProjectLog(input) &&
  input.workspaceMetaIncluded &&
  input.globalUsersIncluded &&
  input.deletedProjectLogsCollected;

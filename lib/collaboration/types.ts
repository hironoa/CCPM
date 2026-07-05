export type RevisionVector = Record<string, number>;

export type OperationAction = "create" | "update" | "delete" | "resolve";

export type CollaborationScope =
  | { kind: "workspace" }
  | { kind: "project"; projectId: string };

export interface CollaborationOperation {
  operationId: string;
  scope: CollaborationScope;
  actorId: string;
  deviceId: string;
  deviceSequence: number;
  baseRevision: RevisionVector;
  entityType: string;
  entityId: string;
  action: OperationAction;
  changes: Record<string, unknown>;
  createdAt: string;
  generation?: number;
}

export interface FieldConflict {
  conflictId: string;
  entityType: string;
  entityId: string;
  field: string;
  operationIds: string[];
  candidates: Array<{
    operationId: string;
    value: unknown;
    actorId?: string;
    deviceId?: string;
    createdAt?: string;
  }>;
  provisionalValue: unknown;
  resolutionGeneration: number;
}

export interface ProjectSnapshot<T = unknown> {
  snapshotId: string;
  projectId: string;
  schemaVersion: number;
  syncGeneration: number;
  revision: RevisionVector;
  appliedOperationIds: string[];
  data: T;
  createdAt: string;
  logicalRevision?: number;
  checksum?: string;
}

export interface DeviceHead {
  deviceId: string;
  deviceSequence: number;
  revision: RevisionVector;
  segment: number;
  operationCount: number;
  updatedAt: string;
}

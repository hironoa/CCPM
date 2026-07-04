import type { CollaborationScope } from "./types.ts";

const safeId = (value: string) => {
  if (!value || value === ".." || /[\\/\u0000-\u001f]/.test(value) || value.includes("..")) {
    throw new Error(`Unsafe collaboration id: ${JSON.stringify(value)}`);
  }
  return value;
};

const segmentName = (deviceId: string, segment: number) =>
  `${safeId(deviceId)}_${String(segment).padStart(6, "0")}.json`;

export const projectChangesDirectory = (projectId: string) =>
  `changes/project_${safeId(projectId)}`;

export const workspaceChangesDirectory = () => "workspace_changes";

export const scopeChangesDirectory = (scope: CollaborationScope) =>
  scope.kind === "workspace"
    ? workspaceChangesDirectory()
    : projectChangesDirectory(scope.projectId);

export const projectHeadPath = (projectId: string, deviceId: string) =>
  `${projectChangesDirectory(projectId)}/${safeId(deviceId)}_head.json`;

export const workspaceHeadPath = (deviceId: string) =>
  `${workspaceChangesDirectory()}/${safeId(deviceId)}_head.json`;

export const scopeHeadPath = (scope: CollaborationScope, deviceId: string) =>
  `${scopeChangesDirectory(scope)}/${safeId(deviceId)}_head.json`;

export const projectSegmentPath = (
  projectId: string,
  deviceId: string,
  segment: number,
) => `${projectChangesDirectory(projectId)}/${segmentName(deviceId, segment)}`;

export const scopeSegmentPath = (
  scope: CollaborationScope,
  deviceId: string,
  segment: number,
) => `${scopeChangesDirectory(scope)}/${segmentName(deviceId, segment)}`;

export const snapshotDirectory = (projectId: string) =>
  `snapshots/project_${safeId(projectId)}`;

export const snapshotPath = (projectId: string, snapshotId: string) =>
  `${snapshotDirectory(projectId)}/${safeId(snapshotId)}.json`;

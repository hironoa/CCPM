import type { ProjectSnapshot } from "./types.ts";

interface LegacyUser { id: string; name: string }
interface LegacyResource { id: string; name: string; globalUserId?: string; [key: string]: unknown }
interface LegacyTask { id: string; isExpanded?: boolean; [key: string]: unknown }
export interface LegacyWorkspace {
  projectId: string;
  projectName: string;
  globalUsers: LegacyUser[];
  data: Record<string, unknown> & { resources: LegacyResource[]; tasks: LegacyTask[] };
}

export interface MigrationResult {
  backupFiles: string[];
  createdFiles: string[];
  unmatchedResourceIds: string[];
  warnings: string[];
}

export interface MigrationPlan {
  legacy: LegacyWorkspace;
  snapshot: ProjectSnapshot;
  result: MigrationResult;
}

export interface MigrationWriter {
  write(path: string, content: string): Promise<void>;
  read(path: string): Promise<string | null>;
}

export const migrationSummary = (plan: MigrationPlan) => ({
  projectName: plan.legacy.projectName,
  taskCount: plan.legacy.data.tasks.length,
  resourceCount: plan.legacy.data.resources.length,
  backupPath: plan.result.backupFiles[0],
  unmatchedResourceCount: plan.result.unmatchedResourceIds.length,
});

export function planMigration(legacy: LegacyWorkspace): MigrationPlan {
  const usersByName = new Map<string, LegacyUser[]>();
  legacy.globalUsers.forEach((user) => usersByName.set(user.name, [...(usersByName.get(user.name) ?? []), user]));
  const unmatchedResourceIds: string[] = [];
  const resources = legacy.data.resources.map((resource) => {
    if (resource.globalUserId) return { ...resource };
    const candidates = usersByName.get(resource.name) ?? [];
    if (candidates.length !== 1) {
      unmatchedResourceIds.push(resource.id);
      return { ...resource };
    }
    return { ...resource, globalUserId: candidates[0].id };
  });
  const tasks = legacy.data.tasks.map(({ isExpanded: _isExpanded, ...task }) => task);
  const { ganttSettings: _ganttSettings, ...sharedData } = legacy.data;
  const snapshot: ProjectSnapshot = {
    snapshotId: `migration-${legacy.projectId}`,
    projectId: legacy.projectId,
    schemaVersion: 2,
    syncGeneration: 1,
    revision: {},
    appliedOperationIds: [],
    data: { ...sharedData, tasks, resources },
    createdAt: new Date().toISOString(),
  };
  return {
    legacy,
    snapshot,
    result: {
      backupFiles: [`backups/project_${legacy.projectId}.json`],
      createdFiles: [`snapshots/project_${legacy.projectId}/${snapshot.snapshotId}.json`, "collaboration_format.json"],
      unmatchedResourceIds,
      warnings: unmatchedResourceIds.length ? ["対応できないプロジェクト担当者があります"] : [],
    },
  };
}

export async function executeMigration(plan: MigrationPlan, writer: MigrationWriter) {
  const backupPath = plan.result.backupFiles[0];
  const backup = JSON.stringify(plan.legacy);
  await writer.write(backupPath, backup);
  if (await writer.read(backupPath) !== backup) throw new Error("Migration backup verification failed");
  await writer.write(plan.result.createdFiles[0], JSON.stringify(plan.snapshot));
  await writer.write("global_users.json", JSON.stringify(plan.legacy.globalUsers));
  await writer.write("collaboration_format.json", JSON.stringify({ schemaVersion: 2, completedAt: new Date().toISOString() }));
  return plan.result;
}

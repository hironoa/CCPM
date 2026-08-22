import {
  buildProjectPayload,
  type ProjectPayloadInput,
} from "./projectPayload.ts";
import type { GlobalUser, ProjectInfo } from "./types.ts";

export const BACKUP_FORMAT = "ccpm-backup";
export const BACKUP_FORMAT_VERSION = 1;

export interface BackupProjectEntry {
  id: string;
  name: string;
  data: ReturnType<typeof buildProjectPayload>;
}

export interface ProjectBackup {
  format: typeof BACKUP_FORMAT;
  version: number;
  exportedAt: string;
  includesHistory: false;
  projects: BackupProjectEntry[];
  globalUsers: GlobalUser[];
}

export interface BuildBackupInput extends ProjectPayloadInput {
  project: ProjectInfo;
  globalUsers: GlobalUser[];
}

export const buildBackup = (input: BuildBackupInput): ProjectBackup => ({
  format: BACKUP_FORMAT,
  version: BACKUP_FORMAT_VERSION,
  exportedAt: new Date().toISOString(),
  includesHistory: false,
  projects: [
    {
      id: input.project.id,
      name: input.project.name,
      data: buildProjectPayload(input),
    },
  ],
  globalUsers: input.globalUsers,
});

export const serializeBackup = (backup: ProjectBackup): string =>
  JSON.stringify(backup, null, 2);

const pad = (value: number): string => String(value).padStart(2, "0");

const sanitizeProjectName = (projectName: string): string =>
  projectName.replace(/[\\/:*?"<>|\u0000-\u001F\u007F]/g, "").trim() || "project";

export const buildBackupFileName = (projectName: string, now: Date): string => {
  const date = [
    now.getFullYear(),
    pad(now.getMonth() + 1),
    pad(now.getDate()),
  ].join("");
  const time = [pad(now.getHours()), pad(now.getMinutes())].join("");

  return `ccpm-backup-${sanitizeProjectName(projectName)}-${date}-${time}.json`;
};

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

export type ParseBackupResult =
  | { ok: true; backup: ProjectBackup }
  | { ok: false; message: string };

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

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isBackupProjectEntry = (value: unknown): boolean =>
  isObject(value) &&
  typeof value.id === "string" &&
  typeof value.name === "string" &&
  isObject(value.data);

export const parseBackup = (text: string): ParseBackupResult => {
  let parsed: unknown;

  try {
    parsed = JSON.parse(text);
  } catch {
    return {
      ok: false,
      message: "JSONとして読み取れませんでした。ファイルが壊れている可能性があります",
    };
  }

  if (!isObject(parsed)) {
    return { ok: false, message: "CCPMのバックアップファイルではありません" };
  }

  if (parsed.format !== BACKUP_FORMAT) {
    return { ok: false, message: "CCPMのバックアップファイルではありません" };
  }

  if (typeof parsed.version !== "number") {
    return { ok: false, message: "バックアップの形式バージョンが不正です" };
  }

  if (parsed.version > BACKUP_FORMAT_VERSION) {
    return {
      ok: false,
      message: "より新しい形式のバックアップです。アプリを更新してください",
    };
  }

  if (!Array.isArray(parsed.projects) || parsed.projects.length === 0) {
    return { ok: false, message: "バックアップにプロジェクトが含まれていません" };
  }

  if (!parsed.projects.every(isBackupProjectEntry)) {
    return {
      ok: false,
      message: "バックアップのプロジェクト情報が壊れています",
    };
  }

  return {
    ok: true,
    backup: {
      ...parsed,
      globalUsers: Array.isArray(parsed.globalUsers)
        ? parsed.globalUsers
        : [],
    } as ProjectBackup,
  };
};

const pad = (value: number): string => String(value).padStart(2, "0");

export const buildRestoredProjectName = (
  originalName: string,
  now: Date,
): string => {
  const date = [
    now.getFullYear(),
    pad(now.getMonth() + 1),
    pad(now.getDate()),
  ].join("-");
  const time = [pad(now.getHours()), pad(now.getMinutes())].join(":");
  const projectName = originalName.trim() || "プロジェクト";

  return `${projectName}（復元 ${date} ${time}）`;
};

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

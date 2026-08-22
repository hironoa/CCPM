import assert from "node:assert/strict";
import test from "node:test";
import {
  BACKUP_FORMAT,
  BACKUP_FORMAT_VERSION,
  buildBackup,
  buildBackupFileName,
  serializeBackup,
  type BuildBackupInput,
} from "./projectBackup.ts";
import { buildProjectPayload } from "./projectPayload.ts";

const createBackupInput = (): BuildBackupInput => ({
  project: { id: "project-1", name: "サンプル計画" },
  globalUsers: [{ id: "user-1", name: "山田 太郎", role: "開発者" }],
  tasks: [],
  resources: [],
  dailyLogs: [],
  taskStatusLogs: [],
  dailyScrumRecords: {},
  feverHistory: [],
  feverZones: {
    startRed: 10,
    startYellow: 5,
    endRed: 80,
    endYellow: 60,
  },
  bufferConfig: {
    type: "ratio",
    ratio: 50,
    hours: 80,
    endDate: null,
    feedingBufferRatio: 50,
    feedingBufferMode: "task",
  },
  projectStartDate: new Date("2026-07-02T00:00:00.000Z"),
  workingHoursPerDay: 7,
  ganttSettings: {
    viewMode: "wbs",
    columns: [],
    collapsedTasks: [],
    selectedResources: [],
  },
});

test("単一プロジェクトの履歴なしバックアップを生成する", () => {
  const input = createBackupInput();
  const backup = buildBackup(input);

  assert.equal(backup.format, BACKUP_FORMAT);
  assert.equal(backup.version, BACKUP_FORMAT_VERSION);
  assert.equal(backup.includesHistory, false);
  assert.equal(backup.projects.length, 1);
  assert.deepEqual(backup.projects[0], {
    id: "project-1",
    name: "サンプル計画",
    data: buildProjectPayload(input),
  });
  assert.equal(
    backup.projects[0].data.projectStartDate,
    "2026-07-02T00:00:00.000Z",
  );
});

test("ローカル時刻からバックアップファイル名を生成する", () => {
  const now = new Date(2026, 7, 22, 14, 35);

  assert.equal(
    buildBackupFileName("サンプル計画", now),
    "ccpm-backup-サンプル計画-20260822-1435.json",
  );
});

test("ファイル名から使用できない文字を除去する", () => {
  const now = new Date(2026, 7, 22, 14, 35);

  assert.equal(
    buildBackupFileName("開発/計画:第1", now),
    "ccpm-backup-開発計画第1-20260822-1435.json",
  );
});

test("空のプロジェクト名には既定名を使う", () => {
  const now = new Date(2026, 7, 22, 14, 35);

  assert.equal(
    buildBackupFileName("", now),
    "ccpm-backup-project-20260822-1435.json",
  );
});

test("バックアップJSONを往復できる", () => {
  const backup = buildBackup(createBackupInput());

  assert.deepEqual(JSON.parse(serializeBackup(backup)), backup);
});

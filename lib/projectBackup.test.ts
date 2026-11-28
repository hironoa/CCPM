import assert from "node:assert/strict";
import test from "node:test";
import {
  BACKUP_FORMAT,
  BACKUP_FORMAT_VERSION,
  buildBackup,
  buildBackupFileName,
  buildRestoredProjectName,
  parseBackup,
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
  countermeasures: [],
  nonTaskLogs: [],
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

test("ローカル時刻から復元プロジェクト名を生成する", () => {
  const now = new Date(2026, 7, 22, 11, 23);

  assert.equal(
    buildRestoredProjectName("サンプル計画", now),
    "サンプル計画（復元 2026-08-22 11:23）",
  );
  assert.equal(
    buildRestoredProjectName("", now),
    "プロジェクト（復元 2026-08-22 11:23）",
  );
  assert.equal(
    buildRestoredProjectName("   ", now),
    "プロジェクト（復元 2026-08-22 11:23）",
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

test("壊れたJSONのバックアップを拒否する", () => {
  assert.deepEqual(parseBackup("{"), {
    ok: false,
    message: "JSONとして読み取れませんでした。ファイルが壊れている可能性があります",
  });
});

test("オブジェクトではないバックアップを拒否する", () => {
  assert.deepEqual(parseBackup(JSON.stringify("ccpm-backup")), {
    ok: false,
    message: "CCPMのバックアップファイルではありません",
  });
});

test("異なるformatのバックアップを拒否する", () => {
  assert.deepEqual(
    parseBackup(
      JSON.stringify({
        format: "other-backup",
        version: BACKUP_FORMAT_VERSION,
        projects: [{ id: "project-1", name: "サンプル計画", data: {} }],
      }),
    ),
    { ok: false, message: "CCPMのバックアップファイルではありません" },
  );
});

test("数値ではないversionのバックアップを拒否する", () => {
  assert.deepEqual(
    parseBackup(
      JSON.stringify({
        format: BACKUP_FORMAT,
        version: "1",
        projects: [{ id: "project-1", name: "サンプル計画", data: {} }],
      }),
    ),
    { ok: false, message: "バックアップの形式バージョンが不正です" },
  );
});

test("より新しいversionのバックアップを拒否する", () => {
  assert.deepEqual(
    parseBackup(
      JSON.stringify({
        format: BACKUP_FORMAT,
        version: BACKUP_FORMAT_VERSION + 1,
        projects: [{ id: "project-1", name: "サンプル計画", data: {} }],
      }),
    ),
    {
      ok: false,
      message: "より新しい形式のバックアップです。アプリを更新してください",
    },
  );
});

test("プロジェクトを含まないバックアップを拒否する", () => {
  assert.deepEqual(
    parseBackup(
      JSON.stringify({
        format: BACKUP_FORMAT,
        version: BACKUP_FORMAT_VERSION,
        projects: [],
      }),
    ),
    { ok: false, message: "バックアップにプロジェクトが含まれていません" },
  );
});

test("壊れたプロジェクト情報を含むバックアップを拒否する", () => {
  assert.deepEqual(
    parseBackup(
      JSON.stringify({
        format: BACKUP_FORMAT,
        version: BACKUP_FORMAT_VERSION,
        projects: [{ id: "project-1", name: "サンプル計画", data: null }],
      }),
    ),
    { ok: false, message: "バックアップのプロジェクト情報が壊れています" },
  );
});

test("生成したバックアップJSONを解析してプロジェクトデータを往復できる", () => {
  const backup = buildBackup(createBackupInput());
  const result = parseBackup(serializeBackup(backup));

  if (!result.ok) {
    assert.fail(result.message);
  }

  assert.deepEqual(result.backup.projects[0].data.tasks, backup.projects[0].data.tasks);
  assert.deepEqual(
    result.backup.projects[0].data.resources,
    backup.projects[0].data.resources,
  );
  assert.deepEqual(result.backup.projects[0].data, backup.projects[0].data);
});

test("globalUsersが欠損したバックアップでは空配列に正規化する", () => {
  const backup = buildBackup(createBackupInput());
  const serialized = JSON.stringify({
    ...backup,
    globalUsers: undefined,
  });
  const result = parseBackup(serialized);

  if (!result.ok) {
    assert.fail(result.message);
  }

  assert.deepEqual(result.backup.globalUsers, []);
});

test("現在のformat versionのバックアップを受け入れる", () => {
  const result = parseBackup(
    JSON.stringify({
      format: BACKUP_FORMAT,
      version: BACKUP_FORMAT_VERSION,
      projects: [{ id: "project-1", name: "サンプル計画", data: {} }],
    }),
  );

  assert.equal(result.ok, true);
});

test("空のdataオブジェクトを含むバックアップを受け入れる", () => {
  const result = parseBackup(
    JSON.stringify({
      format: BACKUP_FORMAT,
      version: BACKUP_FORMAT_VERSION,
      projects: [{ id: "project-1", name: "サンプル計画", data: {} }],
    }),
  );

  if (!result.ok) {
    assert.fail(result.message);
  }

  assert.deepEqual(result.backup.projects[0].data, {});
});

test("nullのバックアップを拒否する", () => {
  assert.deepEqual(parseBackup("null"), {
    ok: false,
    message: "CCPMのバックアップファイルではありません",
  });
});

test("配列のバックアップを拒否する", () => {
  assert.deepEqual(parseBackup("[]"), {
    ok: false,
    message: "CCPMのバックアップファイルではありません",
  });
});

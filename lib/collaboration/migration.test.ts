import assert from "node:assert/strict";
import test from "node:test";

import { executeMigration, migrationSummary, planMigration, type LegacyWorkspace, type MigrationWriter } from "./migration.ts";

const legacy: LegacyWorkspace = {
  projectId: "p1", projectName: "Project", globalUsers: [{ id: "u1", name: "Alice" }],
  data: {
    tasks: [{ id: "t1", name: "Task", isExpanded: true }],
    resources: [{ id: "r1", name: "Alice" }],
    ganttSettings: { viewMode: "wbs" }, projectStartDate: "2026-07-05T00:00:00.000Z",
  },
};

test("移行計画は一意名を対応付け、個人設定をsnapshotから除外する", () => {
  const plan = planMigration(legacy);
  assert.equal(plan.snapshot.schemaVersion, 2);
  assert.deepEqual(plan.snapshot.revision, {});
  assert.equal((plan.snapshot.data as typeof legacy.data).ganttSettings, undefined);
  assert.equal((plan.snapshot.data as typeof legacy.data).tasks[0].isExpanded, undefined);
  assert.equal((plan.snapshot.data as typeof legacy.data).resources[0].globalUserId, "u1");
});

test("同名利用者が複数なら自動対応せず警告する", () => {
  const plan = planMigration({ ...legacy, globalUsers: [{ id: "u1", name: "Alice" }, { id: "u2", name: "Alice" }] });
  assert.deepEqual(plan.result.unmatchedResourceIds, ["r1"]);
});

test("バックアップを再読込できた後だけ新形式と完了印を書く", async () => {
  const writes = new Map<string, string>();
  const writer: MigrationWriter = {
    write: async (path, content) => { writes.set(path, content); },
    read: async (path) => writes.get(path) ?? null,
  };
  await executeMigration(planMigration(legacy), writer);
  assert.equal(writes.has("collaboration_format.json"), true);
  assert.equal(writes.has("snapshots/project_p1/migration-p1.json"), true);
});

test("移行確認画面用に対象件数とバックアップ先を要約する", () => {
  const summary = migrationSummary(planMigration(legacy));
  assert.deepEqual(summary, {
    projectName: "Project",
    taskCount: 1,
    resourceCount: 1,
    backupPath: "backups/project_p1.json",
    unmatchedResourceCount: 0,
  });
});

import assert from "node:assert/strict";
import test from "node:test";

import type { ProjectSnapshot } from "./types.ts";
import {
  canCollectProjectLog,
  canCollectWorkspaceLog,
  selectSnapshot,
} from "./snapshots.ts";

const snapshot = (
  snapshotId: string,
  revision: Record<string, number>,
  appliedOperationIds: string[],
  overrides: Partial<ProjectSnapshot> = {},
): ProjectSnapshot => ({
  snapshotId,
  projectId: "p1",
  schemaVersion: 2,
  syncGeneration: 1,
  revision,
  appliedOperationIds,
  data: {},
  createdAt: "2026-07-05T00:00:00.000Z",
  ...overrides,
});

test("包含される候補を除外して最新スナップショットを選ぶ", () => {
  const selected = selectSnapshot(
    [snapshot("old", { a: 1 }, ["1"]), snapshot("new", { a: 2 }, ["1", "2"])],
    "p1",
    2,
  );
  assert.equal(selected?.snapshotId, "new");
});

test("部分包含候補を決定規則で選ぶ", () => {
  const selected = selectSnapshot(
    [
      snapshot("snapshot-b", { a: 2 }, ["1", "2"]),
      snapshot("snapshot-a", { b: 2 }, ["3", "4"]),
      snapshot("snapshot-c", { c: 1 }, ["5"]),
    ],
    "p1",
    2,
  );
  assert.equal(selected?.snapshotId, "snapshot-a");
});

test("project・schema不一致と破損候補を除外する", () => {
  assert.equal(
    selectSnapshot(
      [
        snapshot("wrong-project", { a: 4 }, ["1"], { projectId: "p2" }),
        snapshot("wrong-schema", { a: 3 }, ["1"], { schemaVersion: 1 }),
        { ...snapshot("broken", { a: 2 }, ["1"]), data: undefined },
      ],
      "p1",
      2,
    ),
    null,
  );
});

test("プロジェクトログGCは全安全条件が揃った場合だけ許可する", () => {
  const safe = {
    includedByVerifiedSnapshot: true,
    reproducedByNewerSnapshot: true,
    ageDays: 90,
    hasLocalPendingOutbox: false,
  };
  assert.equal(canCollectProjectLog(safe), true);
  assert.equal(canCollectProjectLog({ ...safe, ageDays: 89 }), false);
  assert.equal(canCollectProjectLog({ ...safe, hasLocalPendingOutbox: true }), false);
});

test("workspaceログGCは共有メタ情報と削除プロジェクトの完了も要求する", () => {
  const safe = {
    includedByVerifiedSnapshot: true,
    reproducedByNewerSnapshot: true,
    ageDays: 90,
    hasLocalPendingOutbox: false,
    workspaceMetaIncluded: true,
    globalUsersIncluded: true,
    deletedProjectLogsCollected: true,
  };
  assert.equal(canCollectWorkspaceLog(safe), true);
  assert.equal(canCollectWorkspaceLog({ ...safe, globalUsersIncluded: false }), false);
});

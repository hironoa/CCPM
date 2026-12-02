import assert from "node:assert/strict";
import test from "node:test";

type SyncModule = typeof import("./dailyScrumSync.ts");
type SyncDailyScrumRecord = SyncModule["syncDailyScrumRecord"];

const loadSyncModule = async (): Promise<Partial<SyncModule>> => {
  try {
    return await import("./dailyScrumSync.ts");
  } catch {
    return {};
  }
};

const assertSyncDailyScrumRecord: (
  syncDailyScrumRecord: SyncDailyScrumRecord | undefined,
) => asserts syncDailyScrumRecord is SyncDailyScrumRecord = (syncDailyScrumRecord) => {
  assert.equal(typeof syncDailyScrumRecord, "function");
};

test("保留タスクを予定から保留へ移し、既存順序と目標を維持する", async () => {
  const { syncDailyScrumRecord } = await loadSyncModule();
  assertSyncDailyScrumRecord(syncDailyScrumRecord);

  const record = {
    date: "2026-07-02",
    resourcePlans: {
      r1: {
        plannedTaskIds: ["task-keep", "task-hold"],
        blockedTaskIds: ["task-blocked"],
      },
    },
    goals: { "r1-task-keep": "既存目標" },
  };

  const result = syncDailyScrumRecord(record, [
    { id: "task-keep", resourceId: "r1", status: "in_progress", type: "regular" },
    { id: "task-hold", resourceId: "r1", status: "on_hold", type: "regular" },
    { id: "task-blocked", resourceId: "r1", status: "on_hold", type: "regular" },
  ], ["r1"]);

  assert.deepEqual(result.record.resourcePlans.r1, {
    plannedTaskIds: ["task-keep"],
    blockedTaskIds: ["task-blocked", "task-hold"],
  });
  assert.deepEqual(result.record.goals, record.goals);
  assert.equal(result.changed, true);
});

test("保留解除・完了・削除済みタスクを保留一覧から除外する", async () => {
  const { syncDailyScrumRecord } = await loadSyncModule();
  assertSyncDailyScrumRecord(syncDailyScrumRecord);

  const result = syncDailyScrumRecord({
    date: "2026-07-02",
    resourcePlans: {
      r1: {
        plannedTaskIds: ["task-done"],
        blockedTaskIds: ["task-released", "task-done", "task-deleted"],
      },
    },
    goals: {},
  }, [
    { id: "task-released", resourceId: "r1", status: "todo", type: "regular" },
    { id: "task-done", resourceId: "r1", status: "done", type: "regular" },
  ], ["r1"]);

  assert.deepEqual(result.record.resourcePlans.r1, {
    plannedTaskIds: [],
    blockedTaskIds: [],
  });
  assert.equal(result.changed, true);
});

test("同期対象に差分がなければ元の記録を返す", async () => {
  const { syncDailyScrumRecord } = await loadSyncModule();
  assertSyncDailyScrumRecord(syncDailyScrumRecord);

  const record = {
    date: "2026-07-02",
    resourcePlans: {
      r1: { plannedTaskIds: ["task-keep"], blockedTaskIds: ["task-hold"] },
    },
    goals: {},
  };
  const result = syncDailyScrumRecord(record, [
    { id: "task-keep", resourceId: "r1", status: "todo", type: "regular" },
    { id: "task-hold", resourceId: "r1", status: "on_hold", type: "regular" },
  ], ["r1"]);

  assert.equal(result.record, record);
  assert.equal(result.changed, false);
});

test("別担当者の列へ手動追加した予定と保留タスクを維持する", async () => {
  const { syncDailyScrumRecord } = await loadSyncModule();
  assertSyncDailyScrumRecord(syncDailyScrumRecord);

  const result = syncDailyScrumRecord({
    date: "2026-07-02",
    resourcePlans: {
      r2: {
        plannedTaskIds: ["task-help"],
        blockedTaskIds: ["task-help-hold"],
      },
    },
    goals: {},
  }, [
    { id: "task-help", resourceId: "r1", status: "in_progress", type: "regular" },
    { id: "task-help-hold", resourceId: "r1", status: "on_hold", type: "regular" },
  ], ["r1", "r2"]);

  assert.deepEqual(result.record.resourcePlans.r2, {
    plannedTaskIds: ["task-help"],
    blockedTaskIds: ["task-help-hold"],
  });
});

for (const status of ["todo", "done", "on_hold"] as const) {
  test(`同期で朝会の列が変わっても変わらなくても予定は保持する（${status}）`, async () => {
    const { syncDailyScrumRecord } = await loadSyncModule();
    assertSyncDailyScrumRecord(syncDailyScrumRecord);
    const record = { date: "2026-11-30", goals: {}, resourcePlans: {
      r: { planTaskIds: ["a", "missing"], plannedTaskIds: ["a"], blockedTaskIds: [] },
    } };
    const result = syncDailyScrumRecord(record, [{ id: "a", resourceId: "r", status, type: "regular" }], ["r"]);
    assert.deepEqual(result.record.resourcePlans.r.planTaskIds, ["a", "missing"]);
    assert.equal(result.changed, status !== "todo");
    if (status === "todo") assert.equal(result.record, record);
  });
}


test("保存済みの予定・保留から親を除き、末端と本人の予定・目標は維持する", async () => {
  const { syncDailyScrumRecord } = await loadSyncModule();
  assertSyncDailyScrumRecord(syncDailyScrumRecord);
  const record = {
    date: "2026-12-02",
    resourcePlans: { r1: {
      planTaskIds: ["parent", "child"],
      plannedTaskIds: ["parent", "child"],
      blockedTaskIds: ["hold-parent", "hold-child"],
    } },
    goals: { "r1-child": "目標" },
  };
  const tasks: Parameters<SyncDailyScrumRecord>[1] = [
    { id: "parent", resourceId: "r1", status: "in_progress", type: "regular" },
    { id: "child", parentId: "parent", resourceId: "r1", status: "todo", type: "regular" },
    { id: "hold-parent", resourceId: "r1", status: "on_hold", type: "regular" },
    { id: "hold-child", parentId: "hold-parent", resourceId: "r1", status: "on_hold", type: "regular" },
  ];
  const result = syncDailyScrumRecord(record, tasks, ["r1"]);
  assert.equal(result.changed, true);
  assert.deepEqual(result.record.resourcePlans.r1, {
    planTaskIds: ["parent", "child"], plannedTaskIds: ["child"], blockedTaskIds: ["hold-child"],
  });
  assert.deepEqual(record.resourcePlans.r1.plannedTaskIds, ["parent", "child"]);
  assert.equal(result.record.goals, record.goals);
  const again = syncDailyScrumRecord(result.record, tasks, ["r1"]);
  assert.equal(again.changed, false);
  assert.equal(again.record, result.record);
});

test("保留中の親は自動追加せず、他担当の子がいる親も除外して末端だけ追加する", async () => {
  const { syncDailyScrumRecord } = await loadSyncModule();
  assertSyncDailyScrumRecord(syncDailyScrumRecord);
  const result = syncDailyScrumRecord({
    date: "2026-12-02",
    resourcePlans: { r1: { plannedTaskIds: [], blockedTaskIds: [] } },
    goals: {},
  }, [
    { id: "parent", resourceId: "r1", status: "on_hold", type: "regular" },
    { id: "child", parentId: "parent", resourceId: "r2", status: "todo", type: "regular" },
    { id: "leaf", resourceId: "r1", status: "on_hold", type: "regular" },
    { id: "buffer", resourceId: "r1", status: "on_hold", type: "feeding_buffer" },
  ], ["r1", "r2"]);
  assert.deepEqual(result.record.resourcePlans.r1, { plannedTaskIds: [], blockedTaskIds: ["leaf"] });
});

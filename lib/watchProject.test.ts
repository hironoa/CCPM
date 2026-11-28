import assert from "node:assert/strict";
import { test } from "node:test";
import { buildProjectWatch, buildSavedProjectWatch, hydrateWatchProject, loadWatchProjectData, sortWatchRows, type WatchProject, type WatchRow } from "./watchProject.ts";
import { buildWatchStatus } from "./watchStatus.ts";

const date = "2026-12-01";
const project = (): WatchProject => ({
  tasks: [{ id: "t", name: "作業", type: "regular", status: "in_progress", duration: 8, progress: 25, predecessors: [], resourcePredecessors: [],
    resourceId: "r", actualDuration: 2, remainingDuration: 6, isCritical: true,
    startDate: new Date(2026, 10, 30), endDate: new Date(2026, 11, 2),
    earlyStart: new Date(2026, 10, 30), earlyFinish: new Date(2026, 11, 2),
    lateStart: new Date(2026, 10, 30), lateFinish: new Date(2026, 11, 2),
    manualStartDate: new Date(2026, 10, 30), manualEndDate: new Date(2026, 11, 2),
    baselineEarlyStart: new Date(2026, 10, 30), baselineEarlyFinish: new Date(2026, 11, 1), baselineEndOfFeedingBuffer: new Date(2026, 11, 2) }],
  resources: [{ id: "r", name: "担当", capacity: 6 }],
  dailyLogs: [{ id: "d", taskId: "t", resourceId: "r", date: "2026-11-30", hours: 2 }],
  taskStatusLogs: [{ id: "s", taskId: "t", date: "2026-11-30", progress: 25, remainingDuration: 6 }],
  countermeasures: [{ id: "c", action: "範囲を相談する", owner: "リーダー", createdDate: date, escalated: true }],
  projectStartDate: new Date(2026, 10, 28), workingHoursPerDay: 6,
  bufferConfig: { type: "ratio", ratio: 50, hours: 80, endDate: new Date(2026, 11, 4), feedingBufferRatio: 50, feedingBufferMode: "task" },
  feverZones: { startRed: 10, startYellow: 5, endRed: 80, endYellow: 60 },
});
const json = (value: unknown): unknown => JSON.parse(JSON.stringify(value));

test("JSONの保存データから全ての作業日付・開始日・バッファ終了日をDateへ戻す", () => {
  const original = project();
  const hydrated = hydrateWatchProject(json(original));
  assert.ok(hydrated);
  assert.deepEqual(hydrated, original);
  for (const key of ["startDate", "endDate", "earlyStart", "earlyFinish", "lateStart", "lateFinish", "manualStartDate", "manualEndDate",
    "baselineEarlyStart", "baselineEarlyFinish", "baselineEndOfFeedingBuffer"] as const) assert.ok(hydrated.tasks[0][key] instanceof Date);
  assert.ok(hydrated.projectStartDate instanceof Date);
  assert.ok(hydrated.bufferConfig.endDate instanceof Date);
});

test("開始日なし・不正な形・不正な日付は読み込み失敗にする", () => {
  for (const data of [null, [], {}, { tasks: [] }, { ...project(), projectStartDate: undefined },
    { ...project(), projectStartDate: "invalid" }, { ...project(), tasks: {} }, { ...project(), tasks: [null] },
    { ...project(), tasks: [{ ...project().tasks[0], startDate: "invalid" }] }, { ...project(), resources: {} }]) {
    assert.equal(hydrateWatchProject(data), null);
  }
});

test("旧データの配列と設定にはswitchProjectと同じ既定値を補う", () => {
  const hydrated = hydrateWatchProject({ tasks: [], projectStartDate: new Date(2026, 10, 28) });
  assert.ok(hydrated);
  assert.deepEqual(hydrated, { ...project(), tasks: [], resources: [], dailyLogs: [], taskStatusLogs: [], countermeasures: [],
    bufferConfig: { ...project().bufferConfig, endDate: null } });
  const partial = hydrateWatchProject({ ...project(), countermeasures: undefined, taskStatusLogs: undefined, workingHoursPerDay: 0,
    bufferConfig: { type: "hours", ratio: 20, hours: 12, feedingBufferRatio: 0 } });
  assert.ok(partial);
  assert.deepEqual(partial.countermeasures, []);
  assert.deepEqual(partial.taskStatusLogs, []);
  assert.deepEqual(partial.bufferConfig, { type: "hours", ratio: 20, hours: 12, endDate: null, feedingBufferRatio: 50, feedingBufferMode: "task" });
  assert.equal(partial.workingHoursPerDay, 6);
});

test("ストアの値とJSON往復後の値で見守り集計が一致し、入力を変更しない", t => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date(2026, 11, 1, 12) });
  const original = project();
  const before = structuredClone(original);
  const hydrated = hydrateWatchProject(json(original));
  assert.ok(hydrated);
  const status = buildProjectWatch(original, date);
  assert.deepEqual(buildProjectWatch(hydrated, date), status);
  assert.equal(status.needsAttention, true);
  assert.equal(status.escalations[0].action, "範囲を相談する");
  assert.deepEqual(status.signals.map(signal => signal.date), ["2026-11-30", date]);
  assert.deepEqual(original, before);
});

test("開始直後の休日で稼働日がなければ当日の信号を出す", t => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date(2026, 10, 29, 12) });
  const status = buildProjectWatch(project(), "2026-11-29");
  assert.deepEqual(status.signals.map(signal => signal.date), ["2026-11-29"]);
});

const row = (name: string, count: number, zone: "danger" | "warning" | "safe", state: WatchRow["state"] = "ready"): WatchRow => {
  const status = buildWatchStatus({ date, signals: [{ date, zone }], tasks: [], resources: [], dailyLogs: [], taskStatusLogs: [], countermeasures: [] });
  return { id: name, name, state, status: state === "error" ? null : { ...status, needsAttention: count > 0,
    reasons: Array.from({ length: count }, () => ({ type: "escalation" as const, text: "相談" })) } };
};

test("出番・理由数・赤黄緑・名前順に並べ、失敗は末尾。入力順を変更しない", () => {
  const rows = [row("失敗", 0, "safe", "error"), row("緑", 1, "safe"), row("赤B", 1, "danger"), row("黄", 1, "warning"),
    row("理由多数", 2, "safe"), row("赤A", 1, "danger"), row("見守り緑", 0, "safe"), row("見守り赤", 0, "danger")];
  const before = [...rows];
  assert.deepEqual(sortWatchRows(rows).map(item => item.name), ["理由多数", "赤A", "赤B", "黄", "緑", "見守り赤", "見守り緑", "失敗"]);
  assert.deepEqual(rows, before);
});

test("進捗・状態・種類・先行の無い古い作業は既定値で補い、時間の無い作業は読み込み失敗にする", () => {
  const old = hydrateWatchProject({ projectStartDate: "2026-11-02T00:00:00.000Z", tasks: [{ id: "a", duration: 8 }] });
  assert.deepEqual(old?.tasks.map(task => [task.name, task.progress, task.status, task.type, task.predecessors, task.resourcePredecessors]),
    [["", 0, "todo", "regular", [], []]]);
  assert.equal(hydrateWatchProject({ projectStartDate: "2026-11-02T00:00:00.000Z", tasks: [{ id: "a" }] }), null);
  assert.equal(hydrateWatchProject({ projectStartDate: "2026-11-02T00:00:00.000Z", tasks: [{ id: "a", duration: 8, status: "unknown" }] }), null);
});

test("共同編集の保存先では、スナップショット以後の変更ログを適用して読む。書き込みはしない", async () => {
  const { CollaborativeFileStorageAdapter } = await import("./storage/collaborative-file-adapter.ts");
  const { diffProjectData } = await import("./collaboration/shared-change.ts");
  const files = new Map<string, string>();
  const store = { read: async (path: string) => files.get(path) ?? null, write: async (path: string, text: string) => { files.set(path, text); },
    list: async (prefix: string) => [...files.keys()].filter(path => path.startsWith(prefix)), remove: async (path: string) => { files.delete(path); } };
  const saved = json({ ...project(), countermeasures: [] }) as Record<string, unknown>;
  const base = { loadProject: async () => structuredClone(saved) } as unknown as ConstructorParameters<typeof CollaborativeFileStorageAdapter>[0];
  const adapter = new CollaborativeFileStorageAdapter(base, store, "d1");
  assert.deepEqual(hydrateWatchProject(await loadWatchProjectData(adapter, "p"))?.countermeasures, []);
  // ほかの端末が「上に相談する」を保存した。スナップショットはまだ作り直されていない。
  let sequence = 0;
  const after = { ...saved, countermeasures: json(project().countermeasures) };
  const operations = diffProjectData({ actorId: "u", deviceId: "d2", projectId: "p", revision: {}, nextSequence: () => ++sequence }, saved, after);
  await new CollaborativeFileStorageAdapter(base, store, "d2").appendOperations({ kind: "project", projectId: "p" }, operations);
  const before = new Map(files);
  const loaded = hydrateWatchProject(await loadWatchProjectData(adapter, "p"));
  assert.deepEqual(loaded?.countermeasures, project().countermeasures);
  assert.equal(loaded && buildProjectWatch(loaded, date).needsAttention, true);
  assert.deepEqual(files, before);
  // 共同編集でない保存先は、loadProject の結果をそのまま返す。
  assert.deepEqual(await loadWatchProjectData({ loadProject: async () => saved } as unknown as Parameters<typeof loadWatchProjectData>[0], "p"), saved);
});

test("保存データは再計算してから集計する。計算結果が古い保存データでも、開いたときと同じ信号になる", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date(2026, 11, 1, 12) });
  const { calculateSchedule } = await import("./scheduling/cpm.ts");
  // 開いたときの状態: 残りが大きく増えた作業を、ストアが再計算したもの。
  const changed = project();
  changed.tasks = [{ ...changed.tasks[0], remainingDuration: 80, progress: 2 },
    { ...changed.tasks[0], id: "next", name: "次の作業", predecessors: ["t"], status: "todo", progress: 0, actualDuration: 0, remainingDuration: 8 }];
  const opened = { ...changed, tasks: calculateSchedule(changed) };
  // 保存データ: 数値は新しいが、計算結果（日付・クリティカルの印）は変更前のまま。
  const stale = { ...changed, tasks: changed.tasks.map(task => ({ ...task, isCritical: false,
    earlyFinish: new Date(2026, 10, 30), endDate: new Date(2026, 10, 30) })) };
  const saved = hydrateWatchProject(json(stale));
  assert.ok(saved);
  assert.deepEqual(buildSavedProjectWatch(saved, date), buildProjectWatch(opened, date));
  assert.notDeepEqual(buildProjectWatch(saved, date).signals, buildProjectWatch(opened, date).signals);
  // 循環した先行関係は、呼び出し側が1件だけ失敗として扱えるよう例外にする。
  const cyclic = { ...saved, tasks: saved.tasks.map(task => task.id === "t" ? { ...task, predecessors: ["next"] } : task) };
  assert.throws(() => buildSavedProjectWatch(cyclic, date));
});

test("スナップショットがあれば、そのリビジョンより後の変更だけを適用する", async () => {
  const { CollaborativeFileStorageAdapter } = await import("./storage/collaborative-file-adapter.ts");
  const { diffProjectData } = await import("./collaboration/shared-change.ts");
  const files = new Map<string, string>();
  const store = { read: async (path: string) => files.get(path) ?? null, write: async (path: string, text: string) => { files.set(path, text); },
    list: async (prefix: string) => [...files.keys()].filter(path => path.startsWith(prefix)), remove: async (path: string) => { files.delete(path); } };
  const measure = project().countermeasures[0];
  const plain = json({ ...project(), countermeasures: [{ ...measure, escalated: undefined }] }) as Record<string, unknown>;
  const escalated = json(project()) as Record<string, unknown>;
  const base = { loadProject: async () => null } as unknown as ConstructorParameters<typeof CollaborativeFileStorageAdapter>[0];
  const adapter = new CollaborativeFileStorageAdapter(base, store, "d1");
  // d1 の古い変更（相談を外した）はログに残っている。そのあと別の端末が相談を付け、
  // その結果を含むスナップショットが作られ、別の端末のログだけが回収された。
  let sequence = 0;
  const context = { actorId: "u", deviceId: "d1", projectId: "p", revision: {}, nextSequence: () => ++sequence };
  await adapter.appendOperations({ kind: "project", projectId: "p" }, diffProjectData(context, escalated, plain));
  // 通し番号は端末ごとに続くので、実際にログへ書かれた番号を使う。
  const [old] = await adapter.readOperations({ kind: "project", projectId: "p" }, {});
  await adapter.writeSnapshot({ snapshotId: "s", projectId: "p", schemaVersion: 2, syncGeneration: 1, revision: { d1: old.deviceSequence, d2: 1 },
    appliedOperationIds: [], data: escalated, createdAt: "2026-12-01T00:00:00Z" });
  assert.equal(hydrateWatchProject(await loadWatchProjectData(adapter, "p"))?.countermeasures[0].escalated, true);
  // スナップショットより後の変更は適用する。
  await adapter.appendOperations({ kind: "project", projectId: "p" }, diffProjectData(context, escalated, { ...escalated, countermeasures: [] }));
  assert.deepEqual(hydrateWatchProject(await loadWatchProjectData(adapter, "p"))?.countermeasures, []);
});

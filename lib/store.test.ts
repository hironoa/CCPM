import assert from "node:assert/strict";
import test from "node:test";
import type { ProjectBackup } from "./projectBackup.ts";
import { storageManager } from "./storage/index.ts";
import type { PersistenceAdapter, ProjectInfo } from "./storage/types.ts";
import { useStore } from "./store.ts";
import type { Task } from "./types.ts";

type SaveCall = {
  projectId: string;
  projectName: string;
  data: unknown;
};

type FakeAdapterOptions = {
  id: string;
  projects?: ProjectInfo[];
  projectData?: Record<string, unknown>;
  onSave?: (call: SaveCall) => Promise<void> | void;
};

type FakeAdapter = {
  adapter: PersistenceAdapter;
  saves: SaveCall[];
  deletedProjectIds: string[];
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isUnknownArray = (value: unknown): value is unknown[] =>
  Array.isArray(value);

const createTask = (id: string, name: string): Task => ({
  id,
  name,
  duration: 8,
  status: "todo",
  type: "regular",
  predecessors: [],
  progress: 0,
});

const createBufferConfig = () => ({
  type: "ratio" as const,
  ratio: 50,
  hours: 80,
  endDate: null,
  feedingBufferRatio: 50,
  feedingBufferMode: "task" as const,
});

const createGanttSettings = () => ({
  viewMode: "wbs" as const,
  columns: [],
  collapsedTasks: [],
  selectedResources: [],
});

const createPersistedProjectData = (taskId: string, taskName: string) => ({
  tasks: [createTask(taskId, taskName)],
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
  bufferConfig: createBufferConfig(),
  projectStartDate: "2026-01-05T00:00:00.000Z",
  workingHoursPerDay: 6,
  ganttSettings: createGanttSettings(),
  versions: [],
});

const createFakeAdapter = (options: FakeAdapterOptions): FakeAdapter => {
  let projects = [...(options.projects ?? [])];
  const projectData = new Map<string, unknown>(
    Object.entries(options.projectData ?? {}),
  );
  const saves: SaveCall[] = [];
  const deletedProjectIds: string[] = [];

  const adapter = {
    id: options.id,
    name: `${options.id}保存先`,
    description: "B-4回帰テスト用の保存先",
    isReady: () => true,
    listProjects: async (): Promise<ProjectInfo[]> =>
      projects.map((project) => ({ ...project })),
    loadProject: async (projectId: string): Promise<unknown | null> =>
      projectData.get(projectId) ?? null,
    saveProject: async (
      projectId: string,
      projectName: string,
      data: unknown,
    ): Promise<void> => {
      const call = { projectId, projectName, data };
      saves.push(call);
      await options.onSave?.(call);
      projectData.set(projectId, data);
      if (projects.some((project) => project.id === projectId)) {
        projects = projects.map((project) =>
          project.id === projectId ? { id: projectId, name: projectName } : project,
        );
      } else {
        projects = [...projects, { id: projectId, name: projectName }];
      }
    },
    deleteProject: async (projectId: string): Promise<void> => {
      deletedProjectIds.push(projectId);
      projects = projects.filter((project) => project.id !== projectId);
      projectData.delete(projectId);
    },
    loadGlobalUsers: async (): Promise<unknown[]> => [],
    saveGlobalUsers: async (_users: unknown[]): Promise<void> => {},
  } satisfies PersistenceAdapter;

  return { adapter, saves, deletedProjectIds };
};

const installStorageAdapter = (
  initialAdapter: PersistenceAdapter,
  selectAdapter?: (
    adapterId: string,
  ) => PersistenceAdapter | Promise<PersistenceAdapter>,
) => {
  const originalGetAdapter = storageManager.getAdapter;
  const originalSetAdapter = storageManager.setAdapter;
  const originalGetActiveAdapterId = storageManager.getActiveAdapterId;
  let activeAdapter = initialAdapter;

  storageManager.getAdapter = () => activeAdapter;
  storageManager.setAdapter = async (adapterId: string): Promise<void> => {
    if (!selectAdapter) {
      throw new Error(`Unexpected adapter switch: ${adapterId}`);
    }
    activeAdapter = await selectAdapter(adapterId);
  };
  storageManager.getActiveAdapterId = () => activeAdapter.id;

  return async (): Promise<void> => {
    try {
      await useStore.getState().saveDataNow();
    } catch {
      // 失敗する保存を扱うテストでも、次のテストへ待機状態を持ち越さない。
    }
    storageManager.getAdapter = originalGetAdapter;
    storageManager.setAdapter = originalSetAdapter;
    storageManager.getActiveAdapterId = originalGetActiveAdapterId;
  };
};

const setProjectState = (
  projectId: string,
  projectName: string,
  taskName: string,
  projects: ProjectInfo[],
): void => {
  useStore.setState({
    currentProjectId: projectId,
    currentProjectName: projectName,
    projects,
    tasks: [createTask(`task-${projectId}`, taskName)],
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
    versions: [],
    currentUserId: "",
    globalUsers: [],
    saveState: "idle",
    saveFailure: null,
    isLoading: false,
    projectStartDate: new Date("2026-01-05T00:00:00.000Z"),
    workingHoursPerDay: 6,
    bufferConfig: createBufferConfig(),
    ganttSettings: createGanttSettings(),
    staleOutboxOperations: [],
  });
};

const savedTaskName = (call: SaveCall, taskId: string): string | undefined => {
  if (!isRecord(call.data) || !isUnknownArray(call.data.tasks)) return undefined;

  for (const task of call.data.tasks) {
    if (
      isRecord(task) &&
      task.id === taskId &&
      typeof task.name === "string"
    ) {
      return task.name;
    }
  }

  return undefined;
};

const emptyBackup: ProjectBackup = {
  format: "ccpm-backup",
  version: 1,
  exportedAt: "2026-01-05T00:00:00.000Z",
  includesHistory: false,
  projects: [],
  globalUsers: [],
};

const wait = (milliseconds: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, milliseconds));

const waitFor = async (
  predicate: () => boolean,
  failureMessage: string,
): Promise<void> => {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    if (predicate()) return;
    await new Promise<void>((resolve) => setImmediate(resolve));
  }
  assert.fail(failureMessage);
};

const deferred = (): { promise: Promise<void>; resolve: () => void } => {
  let resolvePromise!: () => void;
  const promise = new Promise<void>((resolve) => {
    resolvePromise = resolve;
  });
  return { promise, resolve: resolvePromise };
};

test("編集直後にプロジェクトを切り替えても編集は保存される", async (t) => {
  const fake = createFakeAdapter({
    id: "local",
    projects: [
      { id: "A", name: "プロジェクトA" },
      { id: "B", name: "プロジェクトB" },
    ],
    projectData: {
      B: createPersistedProjectData("task-B", "Bの状態"),
    },
  });
  t.after(installStorageAdapter(fake.adapter));
  setProjectState("A", "プロジェクトA", "編集前", [
    { id: "A", name: "プロジェクトA" },
    { id: "B", name: "プロジェクトB" },
  ]);

  useStore.setState({ tasks: [createTask("task-A", "Aの編集後")] });
  await useStore.getState().saveData();
  await useStore.getState().switchProject("B");

  const savedA = fake.saves.find((call) => call.projectId === "A");
  assert.ok(savedA, "切り替え前のプロジェクトAが保存されるべきです");
  assert.equal(
    savedTaskName(savedA, "task-A"),
    "Aの編集後",
    "プロジェクトAには編集後のタスク名が保存されるべきです",
  );
});

test("保存待ちは切り替え後の状態を書かない", async (t) => {
  const fake = createFakeAdapter({
    id: "local",
    projects: [
      { id: "A", name: "プロジェクトA" },
      { id: "B", name: "プロジェクトB" },
    ],
    projectData: {
      B: createPersistedProjectData("task-B", "Bの状態"),
    },
  });
  t.after(installStorageAdapter(fake.adapter));
  setProjectState("A", "プロジェクトA", "編集前", [
    { id: "A", name: "プロジェクトA" },
    { id: "B", name: "プロジェクトB" },
  ]);

  useStore.setState({ tasks: [createTask("task-A", "Aの編集後")] });
  await useStore.getState().saveData();
  await useStore.getState().switchProject("B");

  const savedA = fake.saves.find((call) => call.projectId === "A");
  assert.ok(savedA, "切り替え前のプロジェクトAが保存されるべきです");
  assert.notEqual(
    savedTaskName(savedA, "task-A"),
    "Bの状態",
    "プロジェクトAの保存へ切り替え後のプロジェクトBの状態を混ぜてはいけません",
  );
});

test("新規プロジェクトの作成でも保存待ちは失われない", async (t) => {
  const fake = createFakeAdapter({
    id: "local",
    projects: [{ id: "A", name: "プロジェクトA" }],
  });
  t.after(installStorageAdapter(fake.adapter));
  setProjectState("A", "プロジェクトA", "編集前", [
    { id: "A", name: "プロジェクトA" },
  ]);

  useStore.setState({ tasks: [createTask("task-A", "Aの編集後")] });
  await useStore.getState().saveData();
  await useStore.getState().createProject("新規プロジェクト");

  const savedA = fake.saves.find((call) => call.projectId === "A");
  assert.ok(savedA, "新規作成の前にプロジェクトAが保存されるべきです");
  assert.equal(
    savedTaskName(savedA, "task-A"),
    "Aの編集後",
    "新規作成前の編集内容を失ってはいけません",
  );
});

test("バックアップからの復元でも保存待ちは失われない", async (t) => {
  const fake = createFakeAdapter({
    id: "local",
    projects: [{ id: "A", name: "プロジェクトA" }],
  });
  t.after(installStorageAdapter(fake.adapter));
  setProjectState("A", "プロジェクトA", "編集前", [
    { id: "A", name: "プロジェクトA" },
  ]);

  useStore.setState({ tasks: [createTask("task-A", "Aの編集後")] });
  await useStore.getState().saveData();
  await useStore.getState().restoreBackup(emptyBackup);

  const savedA = fake.saves.find((call) => call.projectId === "A");
  assert.ok(savedA, "復元の前にプロジェクトAが保存されるべきです");
  assert.equal(
    savedTaskName(savedA, "task-A"),
    "Aの編集後",
    "復元前の編集内容を失ってはいけません",
  );
});

test("保存先の切り替えは切り替え前のアダプターへ保存する", async (t) => {
  const beforeAdapter = createFakeAdapter({
    id: "local",
    projects: [{ id: "A", name: "プロジェクトA" }],
  });
  const afterAdapter = createFakeAdapter({
    id: "file",
    projects: [{ id: "B", name: "プロジェクトB" }],
    projectData: {
      B: createPersistedProjectData("task-B", "Bの状態"),
    },
  });
  t.after(
    installStorageAdapter(beforeAdapter.adapter, async (adapterId) => {
      assert.equal(
        adapterId,
        "file",
        "保存先の切り替えはfileアダプターを選ぶべきです",
      );
      return afterAdapter.adapter;
    }),
  );
  setProjectState("A", "プロジェクトA", "編集前", [
    { id: "A", name: "プロジェクトA" },
  ]);

  useStore.setState({ tasks: [createTask("task-A", "Aの編集後")] });
  await useStore.getState().saveData();
  await useStore.getState().switchStorageProvider("file");

  const savedA = beforeAdapter.saves.find((call) => call.projectId === "A");
  assert.ok(savedA, "切り替え前の保存先へプロジェクトAを保存するべきです");
  assert.equal(
    afterAdapter.saves.length,
    0,
    "切り替え先の保存先へ切り替え前のプロジェクトを書き込んではいけません",
  );
});

test("削除するプロジェクト宛ての保存待ちは破棄される", async (t) => {
  const fake = createFakeAdapter({
    id: "local",
    projects: [
      { id: "A", name: "プロジェクトA" },
      { id: "B", name: "プロジェクトB" },
    ],
    projectData: {
      B: createPersistedProjectData("task-B", "Bの状態"),
    },
  });
  t.after(installStorageAdapter(fake.adapter));
  setProjectState("A", "プロジェクトA", "Aの編集後", [
    { id: "A", name: "プロジェクトA" },
    { id: "B", name: "プロジェクトB" },
  ]);

  await useStore.getState().saveData();
  await useStore.getState().deleteProject("A");
  const savesAfterDelete = fake.saves.length;
  await wait(700);

  assert.equal(
    fake.saves.length,
    savesAfterDelete,
    "削除後に待機していた保存が遅れて書き込みを起こしてはいけません",
  );
  assert.equal(
    fake.saves.filter((call) => call.projectId === "A").length,
    0,
    "削除済みプロジェクトAへ保存して復活させてはいけません",
  );
  assert.deepEqual(
    fake.deletedProjectIds,
    ["A"],
    "プロジェクトAだけを削除するべきです",
  );
});

test("別プロジェクト宛ての保存待ちは削除でも失われない", async (t) => {
  const fake = createFakeAdapter({
    id: "local",
    projects: [
      { id: "A", name: "プロジェクトA" },
      { id: "B", name: "プロジェクトB" },
    ],
  });
  t.after(installStorageAdapter(fake.adapter));
  setProjectState("A", "プロジェクトA", "Aの編集後", [
    { id: "A", name: "プロジェクトA" },
    { id: "B", name: "プロジェクトB" },
  ]);

  await useStore.getState().saveData();
  await useStore.getState().deleteProject("B");

  const savedA = fake.saves.find((call) => call.projectId === "A");
  assert.ok(savedA, "別プロジェクトの削除前にプロジェクトAを保存するべきです");
  assert.equal(
    savedTaskName(savedA, "task-A"),
    "Aの編集後",
    "別プロジェクトを削除してもプロジェクトAの編集を失ってはいけません",
  );
});

test("保存に失敗したらプロジェクトを切り替えない", async (t) => {
  const fake = createFakeAdapter({
    id: "local",
    projects: [
      { id: "A", name: "プロジェクトA" },
      { id: "B", name: "プロジェクトB" },
    ],
    projectData: {
      B: createPersistedProjectData("task-B", "Bの状態"),
    },
    onSave: async () => {
      throw new Error("保存失敗");
    },
  });
  t.after(installStorageAdapter(fake.adapter));
  setProjectState("A", "プロジェクトA", "Aの編集後", [
    { id: "A", name: "プロジェクトA" },
    { id: "B", name: "プロジェクトB" },
  ]);

  await useStore.getState().saveData();
  await useStore.getState().switchProject("B");

  const state = useStore.getState();
  assert.equal(
    state.currentProjectId,
    "A",
    "保存に失敗したときはプロジェクトBへ切り替えてはいけません",
  );
  assert.equal(
    state.saveState,
    "failed",
    "保存に失敗した状態を画面に残すべきです",
  );
  assert.ok(state.saveFailure, "保存失敗の詳細を保持するべきです");
});

test("復元は保存に失敗したら例外を投げる", async (t) => {
  const fake = createFakeAdapter({
    id: "local",
    projects: [{ id: "A", name: "プロジェクトA" }],
    onSave: async () => {
      throw new Error("保存失敗");
    },
  });
  t.after(installStorageAdapter(fake.adapter));
  setProjectState("A", "プロジェクトA", "Aの編集後", [
    { id: "A", name: "プロジェクトA" },
  ]);

  await useStore.getState().saveData();

  await assert.rejects(
    useStore.getState().restoreBackup(emptyBackup),
    /保存できていない変更があるため、復元を中止しました。/,
    "保存に失敗した復元は呼び出し元へ例外を返すべきです",
  );
});

test("再試行は保存をやり直す", async (t) => {
  let attempts = 0;
  const fake = createFakeAdapter({
    id: "local",
    projects: [{ id: "A", name: "プロジェクトA" }],
    onSave: async () => {
      attempts += 1;
      if (attempts === 1) {
        throw new Error("最初の保存失敗");
      }
    },
  });
  t.after(installStorageAdapter(fake.adapter));
  setProjectState("A", "プロジェクトA", "Aの編集後", [
    { id: "A", name: "プロジェクトA" },
  ]);

  await useStore.getState().saveData();
  await assert.rejects(
    useStore.getState().saveDataNow(),
    /最初の保存失敗/,
    "最初の保存は失敗する前提です",
  );
  useStore.getState().retrySave();
  await wait(700);

  assert.equal(attempts, 2, "再試行で2回目の保存を開始するべきです");
  assert.equal(
    fake.saves.length,
    2,
    "最初の失敗と再試行の2回を保存先が受け取るべきです",
  );
});

test("保存は直列に実行される", async (t) => {
  const firstSave = deferred();
  const startedTaskNames: string[] = [];
  let saveCount = 0;
  const fake = createFakeAdapter({
    id: "local",
    projects: [{ id: "A", name: "プロジェクトA" }],
    onSave: async (call) => {
      const taskName = savedTaskName(call, "task-A");
      if (taskName) startedTaskNames.push(taskName);
      saveCount += 1;
      if (saveCount === 1) {
        await firstSave.promise;
      }
    },
  });
  t.after(installStorageAdapter(fake.adapter));
  setProjectState("A", "プロジェクトA", "1件目", [
    { id: "A", name: "プロジェクトA" },
  ]);

  await useStore.getState().saveData();
  const firstFlush = useStore.getState().saveDataNow();
  let secondFlush: Promise<void> | undefined;

  try {
    await waitFor(
      () => startedTaskNames.length === 1,
      "最初の保存が開始されるべきです",
    );
    useStore.setState({ tasks: [createTask("task-A", "2件目")] });
    await useStore.getState().saveData();
    secondFlush = useStore.getState().saveDataNow();
    await waitFor(
      () => startedTaskNames.length === 1,
      "1件目が完了するまで2件目の書き込みを開始してはいけません",
    );

    assert.equal(
      startedTaskNames[0],
      "1件目",
      "最初に積んだ保存から書き込みを開始するべきです",
    );
  } finally {
    firstSave.resolve();
    await firstFlush;
    if (secondFlush) await secondFlush;
  }

  assert.deepEqual(
    startedTaskNames,
    ["1件目", "2件目"],
    "書き込みの開始順は保存要求の順序と一致するべきです",
  );
});

test("進行中の保存が終わるまでプロジェクトを削除しない", async (t) => {
  const firstSave = deferred();
  let saveCount = 0;
  const fake = createFakeAdapter({
    id: "local",
    projects: [
      { id: "A", name: "プロジェクトA" },
      { id: "B", name: "プロジェクトB" },
    ],
    projectData: {
      B: createPersistedProjectData("task-B", "Bの状態"),
    },
    onSave: async () => {
      saveCount += 1;
      if (saveCount === 1) {
        await firstSave.promise;
      }
    },
  });
  t.after(installStorageAdapter(fake.adapter));
  setProjectState("A", "プロジェクトA", "Aの編集後", [
    { id: "A", name: "プロジェクトA" },
    { id: "B", name: "プロジェクトB" },
  ]);

  await useStore.getState().saveData();
  await wait(700);
  await waitFor(
    () => fake.saves.length === 1,
    "デバウンス発火後に最初の保存が開始されるべきです",
  );
  await useStore.getState().saveData();

  let deletion: Promise<void> | undefined;
  try {
    deletion = useStore.getState().deleteProject("A");
    assert.equal(
      fake.deletedProjectIds.length,
      0,
      "進行中の保存が完了するまでプロジェクトAを削除してはいけません",
    );
  } finally {
    firstSave.resolve();
    if (deletion) await deletion;
  }

  assert.deepEqual(
    fake.deletedProjectIds,
    ["A"],
    "進行中の保存が完了した後にプロジェクトAを削除するべきです",
  );
});

test("共有編集は循環依存を保存せず、既存のタスクを保つ", async () => {
  const fake = createFakeAdapter({ id: "cycle-regression" });
  const restore = installStorageAdapter(fake.adapter);
  try {
    setProjectState("cycle", "cycle", "A", []);
    const a = createTask("a", "A");
    const b = { ...createTask("b", "B"), predecessors: ["a"] };
    useStore.setState({ tasks: [a, b] });
    useStore.getState().recalculateSchedule(useStore.getState().projectStartDate);
    const before = structuredClone(useStore.getState().tasks);
    useStore.getState().updateTask("a", { predecessors: ["b"] });
    await useStore.getState().saveDataNow();
    assert.deepEqual(useStore.getState().tasks, before);
    assert.equal(fake.saves.length, 0);
  } finally {
    await restore();
  }
});


test("実績日付の上書きは保存・プロジェクト再読み込み・版復元で残る", async (t) => {
  const fake = createFakeAdapter({ id: "local", projects: [{ id: "actual-dates", name: "実績日付" }] });
  t.after(installStorageAdapter(fake.adapter));
  setProjectState("actual-dates", "実績日付", "作業", [{ id: "actual-dates", name: "実績日付" }]);
  const task = { ...createTask("a", "作業"), status: "done" as const, progress: 100,
    actualStartDate: "2026-01-05", actualEndDate: "2026-01-08" };
  useStore.setState({ tasks: [task] });
  await useStore.getState().saveDataNow();
  await useStore.getState().switchProject("actual-dates");
  assert.equal(useStore.getState().tasks[0].actualStartDate, "2026-01-05");
  assert.equal(useStore.getState().tasks[0].actualEndDate, "2026-01-08");
  useStore.setState({ versions: [{ id: "actual-version", timestamp: "2026-01-09", author: "test", message: "実績日付",
    data: { ...createPersistedProjectData("a", "作業"), tasks: [task] } }] });
  useStore.getState().restoreVersion("actual-version");
  assert.equal(useStore.getState().tasks[0].actualEndDate, "2026-01-08");
});

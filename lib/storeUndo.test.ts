import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { endUndoGroup, setUndoGroupKeyProvider, useStore } from "./store.ts";
import type { Task } from "./types.ts";
import type { CollaborationOperation } from "./collaboration/types.ts";
import { getWbsClearUpdates } from "./wbsClipboard.ts";
import { clearNotifications, getNotifications } from "./notifications.ts";

const initialState = useStore.getState();
let projectSequence = 0;
let saves = 0;
const createTask = (id: string): Task => ({
  id, name: id, duration: 8, status: "todo", type: "regular",
  predecessors: [], resourcePredecessors: [], progress: 0,
  actualDuration: 0, remainingDuration: 8,
  startDate: new Date(2026, 0, 5), endDate: new Date(2026, 0, 6),
});

beforeEach(() => {
  projectSequence += 1;
  saves = 0;
  useStore.setState({
    ...initialState,
    currentProjectId: `setup-${projectSequence}`,
    currentProjectName: "Undoテスト",
    isLoading: false,
    projectStartDate: new Date(2026, 0, 5),
    tasks: [createTask("a"), createTask("b"), createTask("c")],
    saveData: async () => { saves += 1; },
  });
  useStore.getState().recalculateSchedule(useStore.getState().projectStartDate);
  // 実際のプロジェクト切り替えと同じ境界で、初期化中の履歴を消す。
  useStore.setState({ currentProjectId: `undo-project-${projectSequence}` });
});

afterEach(() => {
  setUndoGroupKeyProvider(null);
  useStore.setState(initialState);
  clearNotifications();
});

const remoteOperation = (changes: Record<string, unknown>): CollaborationOperation => ({
  operationId: `remote-${projectSequence}`,
  scope: { kind: "project", projectId: useStore.getState().currentProjectId! },
  actorId: "other-user", deviceId: "other-device", deviceSequence: 1,
  baseRevision: {}, entityType: "task", entityId: "a", action: "update",
  changes, createdAt: "2026-01-06T00:00:00.000Z",
});

test("updateTaskの名前変更をundo・redoし、既存保存経路と通知を使う", async () => {
  useStore.getState().updateTask("a", { name: "変更後" });
  await Promise.resolve();
  assert.equal(useStore.getState().canUndo, true);
  const beforeUndoSaves = saves;
  useStore.getState().undo();
  assert.equal(useStore.getState().tasks[0].name, "a");
  assert.equal(saves, beforeUndoSaves + 1);
  assert.equal(getNotifications().at(-1)?.message, "元に戻しました");
  assert.equal(getNotifications().at(-1)?.tone, "info");
  useStore.getState().redo();
  assert.equal(useStore.getState().tasks[0].name, "変更後");
  assert.equal(saves, beforeUndoSaves + 2);
  assert.equal(getNotifications().at(-1)?.message, "やり直しました");
});

test("同期ループの3回のupdateTaskを1回のundoで戻す", async () => {
  const before = structuredClone(useStore.getState().tasks);
  for (const id of ["a", "b", "c"]) useStore.getState().updateTask(id, { name: `${id}変更` });
  await Promise.resolve();
  useStore.getState().undo();
  assert.deepEqual(useStore.getState().tasks, before);
  assert.equal(useStore.getState().canUndo, false);
  useStore.getState().redo();
  assert.deepEqual(useStore.getState().tasks.map(task => task.name), ["a変更", "b変更", "c変更"]);
});

test("addTaskのundoでタスクが消える（microtask確定前でも戻せる）", () => {
  const before = structuredClone(useStore.getState().tasks);
  useStore.getState().addTask({ name: "追加" });
  assert.equal(useStore.getState().tasks.length, before.length + 1);
  useStore.getState().undo();
  assert.deepEqual(useStore.getState().tasks, before);
});

test("deleteTaskのundoは計算済みの日程とDateをそのまま復元する", async () => {
  const before = structuredClone(useStore.getState().tasks);
  useStore.getState().deleteTask("a");
  await Promise.resolve();
  assert.equal(useStore.getState().tasks.some(task => task.id === "a"), false);
  useStore.getState().undo();
  assert.deepEqual(useStore.getState().tasks, before);
  const restored = useStore.getState().tasks.find(task => task.id === "a")!;
  assert.ok(restored.startDate instanceof Date);
  assert.ok(restored.endDate instanceof Date);
  assert.ok(useStore.getState().projectStartDate instanceof Date);
});

test("remote取り込みで対象データが変われば確定待ちを含む履歴を消す", async () => {
  useStore.getState().updateTask("b", { name: "ローカル" });
  useStore.getState().applyRemoteOperations([remoteOperation({ name: "他の人の変更" })]);
  await Promise.resolve();
  assert.equal(useStore.getState().tasks[0].name, "他の人の変更");
  assert.equal(useStore.getState().canUndo, false);
  assert.equal(useStore.getState().canRedo, false);
  useStore.getState().undo();
  assert.equal(useStore.getState().tasks[0].name, "他の人の変更");
});

test("対象を変えないremote操作は履歴を消さない", async () => {
  useStore.getState().updateTask("a", { name: "ローカル" });
  await Promise.resolve();
  useStore.getState().applyRemoteOperations([]);
  assert.equal(useStore.getState().canUndo, true);
  const workspaceOperation: CollaborationOperation = {
    ...remoteOperation({ name: "他プロジェクト" }),
    scope: { kind: "workspace" }, entityType: "project", entityId: "another-project", action: "create",
  };
  useStore.getState().applyRemoteOperations([workspaceOperation]);
  assert.equal(useStore.getState().canUndo, true);
});

test("undo自体は記録せず、空のundoは何もしない", async () => {
  useStore.getState().updateTask("a", { name: "変更" });
  await Promise.resolve();
  useStore.getState().undo();
  await Promise.resolve();
  assert.equal(useStore.getState().canUndo, false);
  assert.equal(useStore.getState().canRedo, true);
  const before = structuredClone(useStore.getState().tasks);
  const beforeSaves = saves;
  useStore.getState().undo();
  assert.deepEqual(useStore.getState().tasks, before);
  assert.equal(saves, beforeSaves);
  useStore.getState().redo();
  await Promise.resolve();
  assert.equal(useStore.getState().canRedo, false);
  assert.equal(useStore.getState().canUndo, true);
});

test("undo後の編集でredoを消し、別操作の履歴は分離する", async () => {
  useStore.getState().updateTask("a", { name: "変更1" });
  await Promise.resolve();
  useStore.getState().updateTask("b", { name: "変更2" });
  await Promise.resolve();
  useStore.getState().undo();
  assert.equal(useStore.getState().tasks[0].name, "変更1");
  assert.equal(useStore.getState().tasks[1].name, "b");
  useStore.getState().updateTask("c", { name: "新変更" });
  await Promise.resolve();
  assert.equal(useStore.getState().canRedo, false);
});

test("表示設定・履歴・自動スクラム生成と同期はundoを作らない", async () => {
  useStore.getState().setActiveView("scrum");
  useStore.setState({ feverHistory: [], versions: [], ganttSettings: { ...useStore.getState().ganttSettings } });
  useStore.getState().getOrCreateDailyScrumRecord("2026-01-05");
  useStore.getState().syncDailyScrumRecord("2026-01-05", "2026-01-05");
  useStore.getState().recordFeverSnapshot(true, "2026-01-05");
  await Promise.resolve();
  assert.equal(useStore.getState().canUndo, false);
});

test("undoは表示設定と自動履歴を巻き戻さない", async () => {
  useStore.getState().updateTask("a", { name: "変更" });
  await Promise.resolve();
  useStore.getState().setActiveView("kanban");
  const zones = { ...useStore.getState().feverZones, startRed: 99 };
  useStore.setState({ feverZones: zones });
  useStore.getState().undo();
  assert.equal(useStore.getState().activeView, "kanban");
  assert.equal(useStore.getState().feverZones, zones);
});

test("プロジェクト境界で確定待ち履歴を破棄する", async () => {
  useStore.getState().updateTask("a", { name: "変更" });
  useStore.setState({ currentProjectId: "別プロジェクト", tasks: [] });
  await Promise.resolve();
  assert.equal(useStore.getState().canUndo, false);
  assert.equal(useStore.getState().canRedo, false);
});


test("対象データが同じproject remote操作は履歴を保持する", async () => {
  useStore.getState().updateTask("a", { name: "ローカル" });
  await Promise.resolve();
  useStore.getState().applyRemoteOperations([remoteOperation({ name: "ローカル" })]);
  assert.equal(useStore.getState().canUndo, true);
});

test("remote変更はundo後のredo履歴も消す", async () => {
  useStore.getState().updateTask("a", { name: "ローカル" });
  await Promise.resolve();
  useStore.getState().undo();
  assert.equal(useStore.getState().canRedo, true);
  useStore.getState().applyRemoteOperations([remoteOperation({ name: "他の人" })]);
  await Promise.resolve();
  assert.equal(useStore.getState().canUndo, false);
  assert.equal(useStore.getState().canRedo, false);
});


test("内容が変わらない再計算ではundo履歴を作らない", async () => {
  const before = useStore.getState().tasks;
  useStore.getState().recalculateSchedule(useStore.getState().projectStartDate);
  assert.notEqual(useStore.getState().tasks, before);
  assert.deepEqual(useStore.getState().tasks, before);
  await Promise.resolve();
  assert.equal(useStore.getState().canUndo, false);
});


test("同じ入力キーの変更はmicrotask境界をまたいでも1手にまとめる", async () => {
  const key = {};
  setUndoGroupKeyProvider(() => key);
  for (const name of ["変", "変更", "変更後"]) {
    useStore.getState().updateTask("a", { name });
    await Promise.resolve();
  }
  useStore.getState().undo();
  assert.equal(useStore.getState().tasks[0].name, "a");
  assert.equal(useStore.getState().canUndo, false);
  useStore.getState().redo();
  assert.equal(useStore.getState().tasks[0].name, "変更後");
});

test("endUndoGroupの前後は同じキーでも別の1手になる", async () => {
  const key = {};
  setUndoGroupKeyProvider(() => key);
  useStore.getState().updateTask("a", { name: "前半" });
  await Promise.resolve();
  endUndoGroup();
  useStore.getState().updateTask("a", { name: "後半" });
  await Promise.resolve();
  useStore.getState().undo();
  assert.equal(useStore.getState().tasks[0].name, "前半");
  assert.equal(useStore.getState().canUndo, true);
  useStore.getState().undo();
  assert.equal(useStore.getState().tasks[0].name, "a");
});

test("providerがnullを返す変更はそれぞれ1手になる", async () => {
  setUndoGroupKeyProvider(() => null);
  for (const name of ["変更1", "変更2", "変更3"]) {
    useStore.getState().updateTask("a", { name });
    await Promise.resolve();
  }
  for (const name of ["変更2", "変更1", "a"]) {
    useStore.getState().undo();
    assert.equal(useStore.getState().tasks[0].name, name);
  }
  assert.equal(useStore.getState().canUndo, false);
});

test("undo直後の同じ入力キーでの編集は新しい1手になる", async () => {
  const key = {};
  setUndoGroupKeyProvider(() => key);
  useStore.getState().updateTask("a", { name: "最初の編集" });
  await Promise.resolve();
  useStore.getState().undo();
  assert.equal(useStore.getState().tasks[0].name, "a");
  useStore.getState().updateTask("a", { name: "打ち直し" });
  await Promise.resolve();
  assert.equal(useStore.getState().canUndo, true);
  assert.equal(useStore.getState().canRedo, false);
  useStore.getState().undo();
  assert.equal(useStore.getState().tasks[0].name, "a");
});


test("undo後の展開変更はredoを消さず、redoも展開状態を保つ", async () => {
  useStore.getState().updateTask("a", { name: "変更後" });
  await Promise.resolve();
  useStore.getState().undo();
  useStore.getState().updateTask("a", { isExpanded: false });
  await Promise.resolve();
  assert.equal(useStore.getState().canRedo, true);
  useStore.getState().redo();
  assert.equal(useStore.getState().tasks[0].name, "変更後");
  assert.equal(useStore.getState().tasks[0].isExpanded, false);
});

test("展開状態だけの変更はundo履歴を作らない", async () => {
  useStore.getState().updateTask("a", { isExpanded: false });
  await Promise.resolve();
  assert.equal(useStore.getState().tasks[0].isExpanded, false);
  assert.equal(useStore.getState().canUndo, false);
});

test("名前変更のundoは復元直前の展開状態を保つ", async () => {
  useStore.getState().updateTask("a", { name: "変更後" });
  await Promise.resolve();
  useStore.getState().updateTask("a", { isExpanded: false });
  await Promise.resolve();
  useStore.getState().undo();
  assert.equal(useStore.getState().tasks[0].name, "a");
  assert.equal(useStore.getState().tasks[0].isExpanded, false);
  assert.equal(useStore.getState().canUndo, false);
});

test("復元したundoとredoだけがundoRevisionを1ずつ増やす", async () => {
  assert.equal(useStore.getState().undoRevision, 0);
  useStore.getState().undo();
  assert.equal(useStore.getState().undoRevision, 0);
  useStore.getState().updateTask("a", { name: "変更後" });
  await Promise.resolve();
  useStore.getState().undo();
  assert.equal(useStore.getState().undoRevision, 1);
  useStore.getState().undo();
  assert.equal(useStore.getState().undoRevision, 1);
  useStore.getState().redo();
  assert.equal(useStore.getState().undoRevision, 2);
  useStore.getState().redo();
  assert.equal(useStore.getState().undoRevision, 2);
});

test("undoRevisionだけの変更はundo履歴に影響しない", async () => {
  useStore.setState({ undoRevision: 1 });
  await Promise.resolve();
  assert.equal(useStore.getState().canUndo, false);
  useStore.getState().updateTask("a", { name: "変更後" });
  await Promise.resolve();
  useStore.setState({ undoRevision: 2 });
  await Promise.resolve();
  assert.equal(useStore.getState().canUndo, true);
  useStore.getState().undo();
  assert.equal(useStore.getState().tasks[0].name, "a");
  assert.equal(useStore.getState().undoRevision, 3);
  assert.equal(useStore.getState().canUndo, false);
});

test("undoで消えた自動スクラム記録を既存の初期化経路で再生成できる", async () => {
  const date = "2026-01-05";
  useStore.getState().updateTask("a", { name: "変更後" });
  await Promise.resolve();
  useStore.getState().getOrCreateDailyScrumRecord(date);
  assert.ok(useStore.getState().dailyScrumRecords[date]);
  useStore.getState().undo();
  assert.equal(useStore.getState().dailyScrumRecords[date], undefined);
  const record = useStore.getState().getOrCreateDailyScrumRecord(date);
  assert.equal(record.date, date);
  assert.equal(useStore.getState().dailyScrumRecords[date], record);
  await Promise.resolve();
  assert.equal(useStore.getState().canUndo, false);
});

test("複数行の残工数リセットは状態ログも数値で更新し、1回のundoで戻る", () => {
  useStore.setState({ tasks: useStore.getState().tasks.map(task => ({ ...task, remainingDuration: 20 })) });
  useStore.setState({ currentProjectId: "remaining-reset" });
  const before = structuredClone(useStore.getState().tasks);
  const beforeLogs = structuredClone(useStore.getState().taskStatusLogs);
  for (const id of ["a", "b"]) {
    const task = useStore.getState().tasks.find(task => task.id === id)!;
    useStore.getState().updateTask(id, getWbsClearUpdates(["remainingDuration", "assignee", "startDate", "endDate", "predecessors"], task));
  }
  for (const id of ["a", "b"]) {
    assert.equal(useStore.getState().tasks.find(task => task.id === id)?.remainingDuration, 8);
    assert.equal(useStore.getState().taskStatusLogs.find(log => log.taskId === id)?.remainingDuration, 8);
  }
  useStore.getState().undo();
  assert.deepEqual(useStore.getState().tasks, before);
  assert.deepEqual(useStore.getState().taskStatusLogs, beforeLogs);
});
test("同階層の行追加と並べ替えを1回のundoで戻せる", () => {
  const before = structuredClone(useStore.getState().tasks);
  useStore.getState().addTask({ name: "新しいタスク", duration: 8, parentId: before[0].parentId });
  const added = useStore.getState().tasks.find(task => !before.some(old => old.id === task.id))!;
  useStore.getState().reorderTask(added.id, "a", "after");
  assert.deepEqual(useStore.getState().tasks.map(task => task.id), ["a", added.id, "b", "c"]);
  assert.equal(useStore.getState().tasks[1].duration, 8);
  useStore.getState().undo();
  assert.deepEqual(useStore.getState().tasks, before);
});

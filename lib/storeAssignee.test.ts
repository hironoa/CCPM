import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { useStore } from "./store.ts";
import type { Task } from "./types.ts";

const initial = useStore.getState();
let sequence = 0;
let created = 0;
let updated = 0;
const task = (id: string): Task => ({ id, name: id, duration: 8, actualDuration: 0, remainingDuration: 8,
  status: "todo", type: "regular", predecessors: [], progress: 0 });
beforeEach(() => {
  created = 0; updated = 0;
  useStore.setState({ ...initial, currentProjectId: `assignee-setup-${++sequence}`, tasks: [task("a"), task("b")],
    resources: [], globalUsers: [], isLoading: false, workingHoursPerDay: 6,
    projectStartDate: new Date(2026, 0, 5), saveData: async () => {}, saveUserPreferences: async () => {},
    addGlobalUser: async (user) => {
      created++;
      const result = { id: `user-${created}`, name: user.name!, defaultCapacity: user.defaultCapacity };
      useStore.setState({ globalUsers: [...useStore.getState().globalUsers, result] });
      await Promise.resolve();
      return result;
    },
    updateTask: (id, updates) => { updated++; initial.updateTask(id, updates); },
  });
  useStore.setState({ currentProjectId: `assignee-test-${sequence}` });
});
afterEach(() => useStore.setState(initial));

test("未登録名の追加と複数タスク割当を1回のUndoで戻し、Redoできる", async () => {
  const count = await useStore.getState().applyWbsUpdates([
    { taskId: "a", updates: {}, assigneeName: "Ａｌｉｃｅ" },
    { taskId: "b", updates: {}, assigneeName: "alice" },
  ]);
  assert.equal(count, 1); assert.equal(created, 1);
  const state = useStore.getState();
  assert.equal(state.resources.length, 1);
  assert.equal(state.resources[0].capacity, 6);
  assert.equal(state.resources[0].productivity, 1);
  assert.equal(state.resources[0].globalUserId, "user-1");
  assert.ok(state.tasks.every((item) => item.resourceId === state.resources[0].id));
  state.undo();
  assert.equal(useStore.getState().resources.length, 0);
  assert.ok(useStore.getState().tasks.every((item) => item.resourceId === undefined));
  assert.equal(useStore.getState().globalUsers.length, 1);
  assert.equal(useStore.getState().canUndo, false);
  useStore.getState().redo();
  assert.equal(useStore.getState().resources.length, 1);
  assert.ok(useStore.getState().tasks.every((item) => item.resourceId === state.resources[0].id));
});
test("同名のグローバルユーザーに紐づけ、既定の稼働時間を使う", async () => {
  useStore.setState({ globalUsers: [{ id: "known", name: "Alice", defaultCapacity: 4 }] });
  assert.equal(await useStore.getState().applyWbsUpdates([{ taskId: "a", updates: {}, assigneeName: "ＡＬＩＣＥ" }]), 1);
  assert.equal(created, 0);
  assert.equal(useStore.getState().resources[0].globalUserId, "known");
  assert.equal(useStore.getState().resources[0].capacity, 4);
});
test("既存リソースと同名なら追加せず、同じ割当には更新を送らない", async () => {
  useStore.setState({ resources: [{ id: "known", name: "Alice", capacity: 8 }], tasks: [{ ...task("a"), resourceId: "known" }] });
  assert.equal(await useStore.getState().applyWbsUpdates([{ taskId: "a", updates: {}, assigneeName: "ａｌｉｃｅ" }]), 0);
  assert.equal(created, 0); assert.equal(updated, 0);
});
test("空と未割当は解除し、1回のUndoで戻る", async () => {
  useStore.setState({ resources: [{ id: "known", name: "Alice", capacity: 8 }],
    tasks: [{ ...task("a"), resourceId: "known" }, { ...task("b"), resourceId: "known" }] });
  useStore.setState({ currentProjectId: `clear-test-${sequence}` });
  await useStore.getState().applyWbsUpdates([{ taskId: "a", updates: {}, assigneeName: "" }, { taskId: "b", updates: {}, assigneeName: "未割当" }]);
  assert.ok(useStore.getState().tasks.every((item) => item.resourceId === undefined));
  useStore.getState().undo();
  assert.ok(useStore.getState().tasks.every((item) => item.resourceId === "known"));
});
test("同期の複数セル更新も1回のUndoで戻し、値が同じなら更新しない", async () => {
  await useStore.getState().applyWbsUpdates([{ taskId: "a", updates: { name: "写す値" } }, { taskId: "b", updates: { name: "写す値" } }]);
  assert.equal(updated, 2);
  useStore.getState().undo();
  assert.deepEqual(useStore.getState().tasks.map((item) => item.name), ["a", "b"]);
  updated = 0;
  await useStore.getState().applyWbsUpdates([{ taskId: "a", updates: { name: "a" } }]);
  assert.equal(updated, 0);
});

test("貼り付け相当の担当名は部分一致の別人に割り当てず、新規追加する", async () => {
  useStore.setState({ resources: [{ id: "sato-taro", name: "佐藤太郎", capacity: 8 }] });
  useStore.setState({ currentProjectId: `exact-assignee-test-${sequence}` });
  const count = await useStore.getState().applyWbsUpdates([{ taskId: "a", updates: {}, assigneeName: "佐藤" }]);
  assert.equal(count, 1);
  assert.equal(created, 1);
  const state = useStore.getState();
  const resource = state.resources.find((item) => item.name === "佐藤");
  assert.ok(resource);
  assert.equal(state.tasks[0].resourceId, resource.id);
  assert.notEqual(state.tasks[0].resourceId, "sato-taro");
  state.undo();
  assert.deepEqual(useStore.getState().resources.map((item) => item.id), ["sato-taro"]);
  assert.equal(useStore.getState().tasks[0].resourceId, undefined);
});

test("見積と現在値と同じ進捗をまとめて更新しても、入力した進捗を維持する", async () => {
  const before = { ...task("a"), duration: 16, actualDuration: 8, remainingDuration: 8, progress: 50, status: "in_progress" as const };
  useStore.setState({ tasks: [before] });
  useStore.setState({ currentProjectId: `coupled-update-test-${sequence}` });
  await useStore.getState().applyWbsUpdates([{ taskId: "a", updates: { duration: 8, progress: 50 } }]);
  const after = useStore.getState().tasks[0];
  assert.equal(updated, 1);
  assert.equal(after.duration, 8);
  assert.equal(after.progress, 50);
  assert.equal(after.status, "in_progress");
  assert.equal(after.remainingDuration, 4);
  useStore.getState().undo();
  assert.deepEqual(useStore.getState().tasks, [before]);
});
test("行の全更新値が現在値と同じなら更新せず、Undo履歴も増やさない", async () => {
  useStore.setState({ tasks: [{ ...task("a"), duration: 16, actualDuration: 8, remainingDuration: 8, progress: 50, status: "in_progress" }] });
  useStore.setState({ currentProjectId: `unchanged-row-test-${sequence}` });
  const before = useStore.getState();
  assert.equal(before.canUndo, false);
  await useStore.getState().applyWbsUpdates([{ taskId: "a", updates: { duration: 16, actualDuration: 8, remainingDuration: 8, progress: 50 } }]);
  assert.equal(updated, 0);
  assert.equal(useStore.getState().tasks, before.tasks);
  assert.equal(useStore.getState().taskStatusLogs, before.taskStatusLogs);
  assert.equal(useStore.getState().canUndo, false);
  assert.equal(useStore.getState().canRedo, false);
  useStore.getState().undo();
  assert.equal(useStore.getState().tasks, before.tasks);
  assert.equal(useStore.getState().undoRevision, before.undoRevision);
});

const deferGlobalUser = (): (() => void) => {
  let resume!: () => void;
  const gate = new Promise<void>((resolve) => { resume = resolve; });
  const addGlobalUser = useStore.getState().addGlobalUser;
  useStore.setState({ addGlobalUser: async (user) => { await gate; return addGlobalUser(user); } });
  return resume;
};

test("登録待ち中に変更した担当は上書きせず、他のエントリとリソース追加は適用する", async () => {
  useStore.setState({ resources: [{ id: "bob", name: "Bob", capacity: 8 }] });
  const resume = deferGlobalUser();
  const pending = useStore.getState().applyWbsUpdates([
    { taskId: "a", updates: {}, assigneeName: "Alice" },
    { taskId: "b", updates: {}, assigneeName: "Alice" },
  ]);
  await useStore.getState().applyWbsUpdates([{ taskId: "a", updates: {}, assigneeName: "Bob" }]);
  // 書き込み対象でないフィールドの変更だけでは、担当の更新を落とさない。
  useStore.getState().updateTask("b", { name: "後から変更した名前" });
  resume();
  assert.equal(await pending, 1);
  const state = useStore.getState();
  const alice = state.resources.find((resource) => resource.name === "Alice");
  assert.ok(alice);
  assert.equal(state.tasks.find((item) => item.id === "a")?.resourceId, "bob");
  assert.equal(state.tasks.find((item) => item.id === "b")?.resourceId, alice.id);
  assert.equal(state.tasks.find((item) => item.id === "b")?.name, "後から変更した名前");
});
test("登録待ち中に削除した対象は例外なく無視し、リソースは追加する", async () => {
  const resume = deferGlobalUser();
  const pending = useStore.getState().applyWbsUpdates([{ taskId: "a", updates: {}, assigneeName: "Alice" }]);
  useStore.getState().deleteTask("a");
  resume();
  assert.equal(await pending, 1);
  assert.equal(useStore.getState().tasks.some((item) => item.id === "a"), false);
  assert.ok(useStore.getState().resources.some((resource) => resource.name === "Alice"));
});
test("登録待ち中に直接変更した更新対象フィールドがあれば、エントリ全体を適用しない", async () => {
  const resume = deferGlobalUser();
  const pending = useStore.getState().applyWbsUpdates([{ taskId: "a", updates: { name: "古い名前", duration: 16 }, assigneeName: "Alice" }]);
  useStore.getState().updateTask("a", { name: "新しい名前" });
  resume();
  await pending;
  const after = useStore.getState().tasks.find((item) => item.id === "a")!;
  assert.equal(after.name, "新しい名前");
  assert.equal(after.duration, 8);
  assert.equal(after.resourceId, undefined);
});
test("担当者登録待ちがなければ、Promiseの完了を待たず同期で更新する", async () => {
  useStore.setState({ resources: [{ id: "bob", name: "Bob", capacity: 8 }] });
  const pending = useStore.getState().applyWbsUpdates([{ taskId: "a", updates: { name: "同期変更" }, assigneeName: "Bob" }]);
  assert.equal(useStore.getState().tasks[0].resourceId, "bob");
  assert.equal(useStore.getState().tasks[0].name, "同期変更");
  assert.equal(created, 0);
  await pending;
});
test("登録待ち中に別の行を追加しても、taskIdのないエントリは上書きせず新規行を追加する", async () => {
  const resume = deferGlobalUser();
  const pending = useStore.getState().applyWbsUpdates([{ updates: { name: "貼り付けた新規行", duration: 8, type: "regular" }, assigneeName: "Alice" }]);
  useStore.getState().addTask({ name: "待機中に追加した行", duration: 8, type: "regular" });
  resume();
  assert.equal(await pending, 1);
  const state = useStore.getState();
  assert.equal(state.tasks.length, 4);
  assert.ok(state.tasks.some((item) => item.name === "待機中に追加した行"));
  const added = state.tasks.find((item) => item.name === "貼り付けた新規行");
  assert.ok(added);
  assert.equal(added.resourceId, state.resources.find((resource) => resource.name === "Alice")?.id);
});

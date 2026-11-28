import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { resolveTodayResourceId, selectTodayResource } from "./todayResource.ts";
import { clearNotifications, getNotifications } from "./notifications.ts";
import { useStore } from "./store.ts";
import { resolveResourceId } from "./preferences.ts";
import { selectTodayTasks } from "./todayTasks.ts";
import { updateTodayDailyLog } from "./todayActions.ts";
import type { GlobalUser, Task } from "./types.ts";

const initial = useStore.getState();
let sequence = 0;
let creations: Partial<GlobalUser>[];
const created: GlobalUser = { id: "new-user", name: "システム/要件エンジニア", defaultCapacity: 6 };

beforeEach(() => {
  creations = [];
  clearNotifications();
  useStore.setState({ ...initial, currentProjectId: `today-person-${++sequence}`, currentUserId: "",
    resources: [{ id: "r", name: "システム/要件エンジニア", capacity: 6 }], globalUsers: [],
    saveData: async () => {}, addGlobalUser: async user => {
      creations.push(user);
      useStore.setState({ globalUsers: [...useStore.getState().globalUsers, created] });
      return created;
    } });
});
afterEach(() => { useStore.setState(initial); clearNotifications(); });

const deferredUser = () => {
  let resolve!: (user: GlobalUser) => void;
  const promise = new Promise<GlobalUser>(complete => { resolve = complete; });
  useStore.setState({ addGlobalUser: async user => { creations.push(user); return promise; } });
  return resolve;
};

test("対応づけ済みなら利用者を作成せず担当者も更新せずに選ぶ", async () => {
  const resources = [{ ...useStore.getState().resources[0], globalUserId: "linked" }];
  useStore.setState({ resources, globalUsers: [{ id: "linked", name: "既存の利用者" }] });
  assert.equal(await selectTodayResource("r"), true);
  assert.equal(useStore.getState().currentUserId, "linked");
  assert.equal(useStore.getState().resources, resources);
  assert.equal(creations.length, 0);
});
test("同名の利用者はNFKC・空白・大小文字を正規化して紐づける", async () => {
  useStore.setState({ resources: [{ id: "r", name: " Ａｌｉｃｅ ", capacity: 6 }],
    globalUsers: [{ id: "existing", name: "alice" }] });
  assert.equal(await selectTodayResource("r"), true);
  assert.equal(useStore.getState().resources[0].globalUserId, "existing");
  assert.equal(useStore.getState().currentUserId, "existing");
  assert.equal(creations.length, 0);
});
test("対応する利用者が無ければ担当者の名前とcapacityで作成して紐づける", async () => {
  assert.equal(await selectTodayResource("r"), true);
  assert.deepEqual(creations, [{ name: "システム/要件エンジニア", defaultCapacity: 6 }]);
  assert.equal(useStore.getState().globalUsers.length, 1);
  assert.equal(useStore.getState().resources[0].globalUserId, "new-user");
  assert.equal(useStore.getState().currentUserId, "new-user");
});
test("非同期作成中の二重実行と作成後の再選択でも利用者は1人だけ", async () => {
  const complete = deferredUser();
  const first = selectTodayResource("r");
  const second = selectTodayResource("r");
  assert.equal(first, second);
  await Promise.resolve();
  assert.equal(creations.length, 1);
  useStore.setState({ globalUsers: [created] });
  complete(created);
  assert.deepEqual(await Promise.all([first, second]), [true, true]);
  assert.equal(await selectTodayResource("r"), true);
  assert.equal(creations.length, 1);
  assert.equal(useStore.getState().globalUsers.length, 1);
});
test("作成待ちでプロジェクトが切り替わったら同じIDの担当者にも紐づけず利用者も選ばない", async () => {
  const complete = deferredUser();
  const selecting = selectTodayResource("r");
  await Promise.resolve();
  const resources = [{ id: "r", name: "別プロジェクトの担当者", capacity: 8 }];
  useStore.setState({ currentProjectId: "other-project", resources });
  complete(created);
  assert.equal(await selecting, false);
  assert.equal(useStore.getState().resources, resources);
  assert.equal(useStore.getState().currentUserId, "");
  assert.equal(getNotifications().length, 0);
});
test("待っている間に別プロジェクトへ移って戻っても古い選択は適用しない", async () => {
  const complete = deferredUser();
  const project = useStore.getState().currentProjectId;
  const selecting = selectTodayResource("r");
  await Promise.resolve();
  useStore.setState({ currentProjectId: "other-project" });
  useStore.setState({ currentProjectId: project });
  complete(created);
  assert.equal(await selecting, false);
  assert.equal(useStore.getState().resources[0].globalUserId, undefined);
  assert.equal(useStore.getState().currentUserId, "");
});
test("作成失敗はerror通知を出し、担当者と利用者の選択を変更しない", async () => {
  useStore.setState({ addGlobalUser: async () => { throw new Error("保存できません"); } });
  assert.equal(await selectTodayResource("r"), false);
  assert.equal(useStore.getState().resources[0].globalUserId, undefined);
  assert.equal(useStore.getState().currentUserId, "");
  assert.equal(getNotifications().at(-1)?.tone, "error");
  assert.match(getNotifications().at(-1)?.detail ?? "", /保存できません/);
});
test("失敗後には選択を再試行できる", async () => {
  const create = useStore.getState().addGlobalUser;
  useStore.setState({ addGlobalUser: async () => { throw new Error("一時的な失敗"); } });
  assert.equal(await selectTodayResource("r"), false);
  useStore.setState({ addGlobalUser: create });
  assert.equal(await selectTodayResource("r"), true);
  assert.equal(creations.length, 1);
  assert.equal(useStore.getState().currentUserId, created.id);
});

test("同名の利用者が別の担当者に使用済みなら新規作成してBへ紐づける", async () => {
  useStore.setState({ resources: [{ id: "a", name: "別の担当者", capacity: 8, globalUserId: "used" },
    { id: "b", name: created.name, capacity: 6 }], globalUsers: [{ id: "used", name: created.name }] });
  assert.equal(await selectTodayResource("b"), true);
  const state = useStore.getState();
  assert.equal(state.resources[0].globalUserId, "used");
  assert.equal(state.resources[1].globalUserId, created.id);
  assert.equal(state.currentUserId, created.id);
  assert.equal(resolveTodayResourceId(state.resources, state.currentUserId, state.currentProjectId), "b");
  assert.equal(creations.length, 1);
});
test("使用済みの同名候補より未使用の同名利用者を再利用する", async () => {
  useStore.setState({ resources: [{ id: "a", name: "A", capacity: 8, globalUserId: "used" },
    { id: "b", name: "B", capacity: 6 }], globalUsers: [{ id: "used", name: "B" }, { id: "free", name: "Ｂ" }] });
  assert.equal(await selectTodayResource("b"), true);
  assert.equal(useStore.getState().resources[1].globalUserId, "free");
  assert.equal(creations.length, 0);
});
test("旧データで同じ利用者にA・Bが紐づいていてもBを選べば表示・実績入力はBになる", async () => {
  const tasks: Task[] = ["a", "b"].map(id => ({ id: `task-${id}`, name: id, resourceId: id,
    type: "regular", status: "todo", progress: 0, duration: 16, predecessors: [] }));
  useStore.setState({ resources: [{ id: "a", name: "A", capacity: 8, globalUserId: "shared" },
    { id: "b", name: "B", capacity: 6, globalUserId: "shared" }], globalUsers: [{ id: "shared", name: "既存" }],
    tasks, dailyLogs: [], taskStatusLogs: [], currentUserId: "shared" });
  assert.equal(resolveTodayResourceId(useStore.getState().resources, "shared", useStore.getState().currentProjectId), null);
  assert.equal(await selectTodayResource("b"), true);
  const state = useStore.getState();
  const resourceId = resolveTodayResourceId(state.resources, state.currentUserId, state.currentProjectId)!;
  assert.equal(resourceId, "b");
  const displayed = selectTodayTasks(state.tasks, resourceId).active;
  assert.deepEqual(displayed.map(task => task.id), ["task-b"]);
  updateTodayDailyLog(useStore.getState, displayed[0].id, "2026-11-30", 3, undefined, resourceId);
  assert.equal(useStore.getState().dailyLogs[0].resourceId, "b");
  assert.equal(useStore.getState().dailyLogs[0].taskId, "task-b");
  assert.equal(resolveResourceId(state.resources, "shared"), "a");
  assert.equal(creations.length, 0);
});
test("選んだ担当者の紐づけが変わったら古い選択を表示に使わない", async () => {
  await selectTodayResource("r");
  const state = useStore.getState();
  assert.equal(resolveTodayResourceId(state.resources, state.currentUserId, state.currentProjectId), "r");
  assert.equal(resolveTodayResourceId([{ id: "r", globalUserId: "other" }], state.currentUserId, state.currentProjectId), null);
});

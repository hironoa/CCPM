import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { endUndoGroup, useStore } from "./store.ts";
import { QUANTITY_FIELDS, parseQuantityInput, quantityProgressUpdates } from "./quantityProgress.ts";
import { getWbsClearUpdates } from "./wbsClipboard.ts";
import type { Task } from "./types.ts";

const initial = useStore.getState();
let sequence = 0;
const task = (actual = 4): Task => ({ id: "a", name: "a", duration: 10, type: "regular", predecessors: [],
  progress: 0, status: "todo", actualDuration: actual, remainingDuration: 10, quantityTotal: 60 });
beforeEach(() => useStore.setState({ ...initial, currentProjectId: `quantity-${++sequence}`, tasks: [task()],
  taskStatusLogs: [], dailyLogs: [], isLoading: false, saveData: async () => {}, projectStartDate: new Date(2026, 0, 5) }));
afterEach(() => useStore.setState(initial));
for (const actual of [0, 4]) test(`件数・残り・状態ログを一度で更新してUndoする（実績${actual}）`, async () => {
  const before = task(actual);
  useStore.setState({ tasks: [before], currentProjectId: `quantity-ready-${sequence}` });
  const updates = quantityProgressUpdates(before, 24, "2026-01-06", [])!;
  assert.deepEqual(updates, { quantityDone: 24, remainingDuration: 6, asOfDate: "2026-01-06" });
  useStore.getState().updateTask("a", updates);
  await Promise.resolve(); endUndoGroup();
  const after = useStore.getState();
  assert.equal(after.tasks[0].quantityDone, 24);
  assert.equal(after.tasks[0].remainingDuration, 6);
  assert.equal(after.tasks[0].progress, actual ? 40 : 0);
  assert.equal(after.tasks[0].status, actual ? "in_progress" : "todo");
  assert.deepEqual(after.taskStatusLogs.map(({ id, ...log }) => log), [{ taskId: "a", date: "2026-01-06", progress: actual ? 40 : 0, remainingDuration: 6, quantityDone: 24 }]);
  useStore.getState().undo();
  assert.deepEqual(useStore.getState().tasks[0], before);
  assert.deepEqual(useStore.getState().taskStatusLogs, []);
  useStore.getState().redo();
  assert.equal(useStore.getState().tasks[0].quantityDone, 24);
});
for (const actual of [0, 4]) test(`全体以上で完了（実績${actual}）と時間の手直しは件数を保持`, () => {
  useStore.setState({ tasks: [task(actual)] });
  useStore.getState().updateTask("a", quantityProgressUpdates(task(actual), 61, "2026-01-06", [])!);
  assert.equal(useStore.getState().tasks[0].status, "done");
  assert.equal(useStore.getState().tasks[0].progress, 100);
  assert.equal(useStore.getState().taskStatusLogs[0].quantityDone, 61);
  useStore.getState().updateTask("a", { remainingDuration: 3, asOfDate: "2026-01-06" });
  assert.equal(useStore.getState().tasks[0].quantityDone, 61);
  assert.equal(useStore.getState().tasks[0].remainingDuration, 3);
  assert.equal(useStore.getState().taskStatusLogs[0].quantityDone, 61);
});
test("量の入力・削除は時間・状態に触れず、3項目を項目ごと削除してUndoできる", async () => {
  const before = { ...task(), quantityDone: 24, quantityUnit: "項目" };
  useStore.setState({ tasks: [before], taskStatusLogs: [{ id: "s", taskId: "a", date: "2026-01-06", progress: 0, remainingDuration: 10, quantityDone: 24 }], currentProjectId: `quantity-ready-${sequence}` });
  await useStore.getState().applyWbsUpdates([{ taskId: "a", updates: getWbsClearUpdates(["quantity"], before) }]);
  for (const field of QUANTITY_FIELDS) assert.equal(Object.hasOwn(useStore.getState().tasks[0], field), false);
  assert.equal(useStore.getState().tasks[0].remainingDuration, 10);
  useStore.getState().undo();
  assert.deepEqual(useStore.getState().tasks[0], before);
  await useStore.getState().applyWbsUpdates([{ taskId: "a", updates: parseQuantityInput("120件")! }]);
  assert.equal(useStore.getState().tasks[0].quantityTotal, 120);
  useStore.getState().undo();
  assert.deepEqual(useStore.getState().tasks[0], before);
});
test("同じ量の確定は更新せず、新規貼付行にも量を持てる", async (t) => {
  const spy = t.mock.method(useStore.getState(), "updateTask");
  await useStore.getState().applyWbsUpdates([{ taskId: "a", updates: parseQuantityInput("60")! }]);
  assert.equal(spy.mock.callCount(), 0);
  await useStore.getState().applyWbsUpdates([{ updates: { name: "new", duration: 8, ...parseQuantityInput("60項目") } }]);
  assert.equal(useStore.getState().tasks.at(-1)?.quantityTotal, 60);
});
test("件数の無い実績0・残り0の従来挙動は未着手を維持", () => {
  useStore.setState({ tasks: [{ ...task(0), quantityTotal: undefined }] });
  useStore.getState().updateTask("a", { remainingDuration: 0, asOfDate: "2026-01-06" });
  assert.equal(useStore.getState().tasks[0].status, "todo");
});

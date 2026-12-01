import assert from "node:assert/strict";
import { afterEach, beforeEach, test, mock } from "node:test";
import { isWorkingDay, useStore } from "./store.ts";
import { parseTaskImportTsv } from "./taskImport.ts";
import { remainingForDate, parseLocalDate, toLocalDateStr } from "./todayTasks.ts";
import { getHistoricalTaskMetrics } from "./evmTaskMetrics.ts";
import { buildProjectPayload } from "./projectPayload.ts";
import { storageManager } from "./storage/index.ts";
import { LocalStorageAdapter } from "./storage/local-adapter.ts";
import { FileStorageAdapter } from "./storage/file-adapter.ts";

const initial = useStore.getState();
let sequence = 0;
beforeEach(() => { mock.timers.enable({ apis: ["Date"], now: new Date(2026, 10, 30).getTime() }); useStore.setState({ ...initial, currentProjectId: `import-dates-${++sequence}`,
  tasks: [], resources: [{ id: "r", name: "佐藤", capacity: 8 }], dailyLogs: [], taskStatusLogs: [],
  feverHistory: [], projectStartDate: new Date(2026, 0, 5), isLoading: false, saveData: async () => {} }); });
afterEach(() => { useStore.setState(initial); mock.timers.reset(); });

const today = () => toLocalDateStr(new Date());
const dayBefore = (offset: number) => {
  const date = parseLocalDate(today());
  date.setDate(date.getDate() + offset);
  return toLocalDateStr(date);
};
const importRows = async (data: string[][], mode: "replace" | "append" = "replace") => {
  const parsed = parseTaskImportTsv(data.map(row => row.join("\t")).join("\n"));
  await useStore.getState().importTaskRows(parsed.rows, mode, parsed.durationIssues);
};
const metrics = () => useStore.getState().tasks.map(task =>
  [task.actualDuration, task.progress, task.remainingDuration, task.status]);

test("休日・祝日を除き均等配分し、端数・合計・担当者・状態ログの日付を保持する", async () => {
  await importRows([
    ["タスク名", "予定", "実績", "残", "実績開始日", "実績終了日", "担当者"],
    ["完了", "8", "1", "0", "2026-01-09", "2026-01-14", "佐藤"],
  ]);
  const state = useStore.getState();
  const task = state.tasks[0];
  assert.deepEqual(state.dailyLogs.map(log => [log.date, log.hours]),
    [["2026-01-09", 0.34], ["2026-01-13", 0.33], ["2026-01-14", 0.33]]);
  assert.ok(Math.abs(state.dailyLogs.reduce((sum, log) => sum + log.hours, 0) - 1) < 1e-9);
  assert.equal(state.dailyLogs.reduce((sum, log) => sum + Math.round(log.hours * 100), 0), 100);
  assert.equal(task.actualDuration, 1);
  assert.ok(state.dailyLogs.every(log => log.resourceId === "r" && !Object.hasOwn(log, "startTime") && isWorkingDay(parseLocalDate(log.date))));
  assert.deepEqual(state.taskStatusLogs.map(log => [log.date, log.progress, log.remainingDuration]), [["2026-01-14", 100, 0]]);
  assert.equal(task.actualStartDate, "2026-01-09");
  assert.equal(task.actualEndDate, "2026-01-14");
  const before = metrics();
  const log = state.dailyLogs[0];
  state.updateDailyLogById(log.id, log.hours, 0);
  assert.deepEqual(metrics(), before);
  state.recalculateSchedule(state.projectStartDate);
  assert.deepEqual(metrics(), before);
});
test("営業日なしの期間は終了日の1件だけ、担当者なし・開始休日も保持する", async () => {
  await importRows([
    ["タスク名", "予定", "実績", "実績開始日", "実績終了日"],
    ["休日", "2", "2", "2026-01-10", "2026-01-12"],
  ]);
  const state = useStore.getState();
  assert.deepEqual(state.dailyLogs.map(log => [log.date, log.hours]), [["2026-01-12", 2]]);
  assert.equal(Object.hasOwn(state.dailyLogs[0], "resourceId"), false);
  assert.equal(state.tasks[0].actualStartDate, "2026-01-10");
});
test("未完了の終了日は捨てて取り込み日まで配分し、残りの状態は今日に記録する", async () => {
  const start = dayBefore(-5);
  await importRows([
    ["タスク名", "予定", "実績", "残", "実績開始日", "実績終了日"],
    ["進行中", "8", "4", "6", start, dayBefore(-3)],
  ]);
  const state = useStore.getState();
  const days: string[] = [];
  for (const date = parseLocalDate(start); toLocalDateStr(date) <= today(); date.setDate(date.getDate() + 1)) {
    if (isWorkingDay(date)) days.push(toLocalDateStr(date));
  }
  assert.deepEqual(state.dailyLogs.map(log => log.date), days.length ? days : [today()]);
  assert.equal(state.tasks[0].actualEndDate, undefined);
  assert.equal(state.taskStatusLogs[0].date, today());
  const before = metrics();
  const log = state.dailyLogs[0];
  state.updateDailyLogById(log.id, log.hours, 0);
  assert.deepEqual(metrics(), before);
});
test("終了日のみは1日分、開始のみの完了は今日まで、未来の開始は終了を開始へそろえる", async () => {
  await importRows([
    ["タスク名", "予定", "実績", "実績開始日", "実績終了日"],
    ["終了のみ", "8", "8", "", dayBefore(-2)],
    ["開始のみ", "8", "8", dayBefore(-2), ""],
    ["未来", "8", "2", dayBefore(5), ""],
  ]);
  const state = useStore.getState();
  assert.deepEqual(state.dailyLogs.filter(log => log.taskId === state.tasks[0].id).map(log => log.date), [dayBefore(-2)]);
  assert.equal(state.taskStatusLogs.find(log => log.taskId === state.tasks[1].id)?.date, today());
  assert.deepEqual(state.dailyLogs.filter(log => log.taskId === state.tasks[2].id).map(log => [log.date, log.hours]), [[dayBefore(5), 2]]);
  assert.equal(state.tasks[2].actualStartDate, dayBefore(5));
});
test("親の日付・実績0・日付なしは作業ログを作らず、実績0の日付は保持する", async () => {
  await importRows([
    ["No", "タスク名", "予定", "実績", "残", "実績開始日", "実績終了日"],
    ["1", "親", "8", "8", "0", dayBefore(-2), dayBefore(-1)],
    ["1.1", "実績0", "8", "0", "0", dayBefore(-2), dayBefore(-1)],
    ["2", "日付なし", "8", "4", "", "", ""],
  ]);
  const state = useStore.getState();
  assert.deepEqual(state.dailyLogs, []);
  assert.equal(state.tasks[0].actualStartDate, undefined);
  assert.equal(state.tasks[0].actualEndDate, undefined);
  assert.equal(state.tasks[1].actualStartDate, dayBefore(-2));
  assert.equal(state.tasks[1].actualEndDate, dayBefore(-1));
  assert.equal(state.taskStatusLogs.find(log => log.taskId === state.tasks[1].id)?.date, dayBefore(-1));
  assert.equal(state.tasks[2].actualDuration, 4);
  assert.ok(state.feverHistory.some(snapshot => snapshot.date === dayBefore(-1) && snapshot.ev === 8));
});
test("件数管理は完了判定を変えず、同じログの再計算でも進捗・残り・状態を維持する", async () => {
  await importRows([
    ["タスク名", "予定", "実績", "残", "量", "実績開始日", "実績終了日"],
    ["件数", "8", "12", "", "60件", dayBefore(-2), dayBefore(-1)],
    ["件数手動残", "8", "2", "7", "60件", dayBefore(-2), ""],
    ["件数完了", "8", "2", "0", "60件", dayBefore(-2), dayBefore(-1)],
  ]);
  const state = useStore.getState();
  assert.deepEqual(state.tasks.map(task => [task.status, task.actualEndDate]),
    [["in_progress", undefined], ["in_progress", undefined], ["done", dayBefore(-1)]]);
  const before = metrics();
  for (const task of state.tasks) {
    const log = state.dailyLogs.find(log => log.taskId === task.id)!;
    state.updateDailyLogById(log.id, log.hours, 0);
  }
  assert.deepEqual(metrics(), before);
});
for (const mode of ["replace", "append"] as const) test(`${mode}: 過去のAC・EV、全日補完、既存指標保持、1回のUndo/Redo`, async () => {
  const start = dayBefore(-3), end = dayBefore(-1);
  const history = [{ date: start, ev: 99, ac: 99, pv: 123, ccProgress: 45, bufferConsumption: 67 }];
  useStore.setState({ currentProjectId: `history-${++sequence}`, feverHistory: history });
  const before = buildProjectPayload(useStore.getState());
  let historyUpdates = 0;
  const unsubscribe = useStore.subscribe((next, prev) => { if (next.feverHistory !== prev.feverHistory) historyUpdates++; });
  await importRows([
    ["タスク名", "予定", "実績", "残", "実績開始日", "実績終了日"],
    ["完了", "8", "4", "0", start, end],
  ], mode);
  unsubscribe();
  const state = useStore.getState();
  const firstRecord = [...state.dailyLogs.map(log => log.date), ...state.taskStatusLogs.map(log => log.date)].sort()[0];
  const expectedDates = new Set(mode === "append" ? [start] : []);
  for (const date = parseLocalDate(firstRecord); toLocalDateStr(date) <= today(); date.setDate(date.getDate() + 1)) {
    expectedDates.add(toLocalDateStr(date));
  }
  assert.deepEqual(state.feverHistory.map(snapshot => snapshot.date), [...expectedDates].sort());
  assert.ok(historyUpdates <= 2);
  const snapshot = state.feverHistory.find(item => item.date === start)!;
  if (mode === "append") {
    assert.deepEqual([snapshot.pv, snapshot.ccProgress, snapshot.bufferConsumption], [123, 45, 67]);
  }
  assert.equal(state.feverHistory.at(-1)?.ac, 4);
  assert.equal(state.feverHistory.find(item => item.date === end)?.ev, 8);
  for (const snapshot of state.feverHistory) {
    if (snapshot.date < firstRecord) {
      assert.deepEqual(snapshot, history[0]);
      continue;
    }
    const metric = getHistoricalTaskMetrics(state.tasks[0], snapshot.date, state.tasks, state.dailyLogs, state.taskStatusLogs);
    assert.equal(snapshot.ac, metric.actual);
    assert.equal(snapshot.ev, 8 * metric.progress / 100);
    if (mode === "replace") {
      state.recordFeverSnapshot(true, snapshot.date);
      assert.deepEqual(useStore.getState().feverHistory.find(item => item.date === snapshot.date), snapshot);
    }
  }
  const after = buildProjectPayload(useStore.getState());
  state.undo();
  assert.deepEqual(buildProjectPayload(useStore.getState()), before);
  state.redo();
  assert.deepEqual(buildProjectPayload(useStore.getState()), after);
  // 通常の編集Undoは取り込み後に記録された自動スナップショットを消さない。
  useStore.getState().updateTask(state.tasks[0].id, { name: "変更" });
  state.recordFeverSnapshot(true, dayBefore(1));
  const automatic = useStore.getState().feverHistory;
  state.undo();
  assert.deepEqual(useStore.getState().feverHistory, automatic);
});

for (const hours of [0.01, 0.02, 0.06, 0.1, 0.2, 0.3, 1, 1.1, 7.7, 2.345]) test(`端数を含む実績${hours}の合計と非ゼロログ`, async () => {
  await importRows([
    ["タスク名", "予定", "実績", "残", "実績開始日", "実績終了日"],
    ["端数", "8", String(hours), "0", "2026-01-05", "2026-01-19"],
  ]);
  const state = useStore.getState();
  assert.ok(Math.abs(state.dailyLogs.reduce((sum, log) => sum + log.hours, 0) - hours) < 1e-9);
  assert.equal(state.tasks[0].actualDuration, hours);
  assert.ok(state.dailyLogs.every(log => log.hours > 0));
  if (Math.round(hours * 100) / 100 === hours) {
    assert.ok(state.dailyLogs.every(log => Math.round(log.hours * 100) / 100 === log.hours));
    assert.equal(state.dailyLogs.reduce((sum, log) => sum + Math.round(log.hours * 100), 0), Math.round(hours * 100));
    assert.ok(Math.max(...state.dailyLogs.map(log => Math.round(log.hours * 100))) - Math.min(...state.dailyLogs.map(log => Math.round(log.hours * 100))) <= 1);
  }
});

for (const mode of ["local", "file"] as const) test(`${mode}: 取り込んだ実績・状態・履歴を保存してストアへ再読込する`, async t => {
  const values = new Map<string, string>([["workspace_meta.json", '{"projects":[]}']]);
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  t.after(() => { if (descriptor) Object.defineProperty(globalThis, "localStorage", descriptor); else Reflect.deleteProperty(globalThis, "localStorage"); });
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
    getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => values.set(key, value), removeItem: (key: string) => values.delete(key),
  } });
  const handle = { name: "workspace", queryPermission: async () => "granted", getFileHandle: async (name: string) => ({
    getFile: async () => ({ text: async () => values.get(name) ?? "null" }),
    createWritable: async () => ({ write: async (text: string) => { values.set(name, text); }, close: async () => {} }),
  }) } as unknown as FileSystemDirectoryHandle;
  const adapter = mode === "local" ? new LocalStorageAdapter()
    : new FileStorageAdapter({ load: async () => handle, save: async () => {}, clear: async () => {} });
  if (adapter instanceof FileStorageAdapter) await adapter.restoreConnection();
  t.mock.method(storageManager, "getAdapter", () => adapter);
  await importRows([
    ["タスク名", "予定", "実績", "実績開始日", "実績終了日"],
    ["保存", "8", "8", dayBefore(-3), dayBefore(-1)],
  ]);
  const before = buildProjectPayload(useStore.getState());
  await adapter.saveProject("saved", "保存", before);
  useStore.setState({ tasks: [], dailyLogs: [], taskStatusLogs: [], feverHistory: [] });
  await useStore.getState().switchProject("saved");
  const after = useStore.getState();
  assert.deepEqual(after.dailyLogs, before.dailyLogs);
  assert.deepEqual(after.taskStatusLogs, before.taskStatusLogs);
  assert.deepEqual(after.feverHistory, before.feverHistory);
  assert.equal(after.tasks[0].actualStartDate, dayBefore(-3));
  assert.equal(after.tasks[0].actualEndDate, dayBefore(-1));
  assert.equal(after.tasks[0].actualDuration, 8);
});

for (const mode of ["replace", "append"] as const) for (const mixed of [false, true]) test(`${mode}: 日付なしの件数行はmainと同じ状態・ログになる (混在=${mixed})`, async () => {
  useStore.setState({ resources: [], projectStartDate: new Date(2026, 10, 30) });
  await importRows([
    ["タスク名", "見積(h)", "実績(h)", "量", "残(h)", "実績開始日"],
    ["QAC", "16", "4", "60件", "", ""],
    ["QAC2", "16", "0", "60件", "", ""],
    ["QAC3", "16", "4", "60件", "6", ""],
    ["QAC4", "16", "20", "10件", "", ""],
    ...(mixed ? [["日付あり", "8", "2", "60件", "", "2026-11-27"]] : []),
  ], mode);
  const state = useStore.getState();
  assert.deepEqual(state.tasks.slice(0, 4).map(t => [t.name, t.status, t.progress, t.actualDuration, t.remainingDuration, t.remainingOverridden === true]), [
    ["QAC", "in_progress", 20, 4, 16, false], ["QAC2", "todo", 0, 0, 16, false],
    ["QAC3", "in_progress", 40, 4, 6, true], ["QAC4", "in_progress", 56, 20, 16, false],
  ]);
  assert.deepEqual(state.tasks.slice(0, 4).map(t => state.taskStatusLogs.filter(l => l.taskId === t.id).map(l => [l.date, l.progress, l.remainingDuration])), [
    [[today(), 20, 16]], [[today(), 0, 16]], [[today(), 40, 6]], [[today(), 56, 16]],
  ]);
  assert.equal(state.dailyLogs.filter(l => state.tasks.slice(0, 4).some(t => t.id === l.taskId)).length, 0);
  if (!mixed) assert.deepEqual(state.feverHistory, []);
});

test("まとめた履歴補完は各日の単日計算と全指標が一致する", async () => {
  await importRows([
    ["No", "タスク名", "見積(h)", "実績(h)", "残(h)", "実績開始日", "実績終了日", "先行タスク"],
    ["1", "親", "16", "0", "", "", "", ""],
    ["1.1", "完了", "8", "7.7", "0", "2026-11-02", "2026-11-12", ""],
    ["1.2", "進行中", "16", "1.1", "6", "2026-11-10", "", "1.1"],
    ["2", "ログなし", "8", "0", "", "", "", ""],
  ]);
  const state = useStore.getState();
  for (const expected of state.feverHistory) {
    state.recordFeverSnapshot(true, expected.date);
    const actual = useStore.getState().feverHistory.find(item => item.date === expected.date)!;
    for (const key of ["pv", "ev", "ac", "ccProgress", "bufferConsumption"] as const) assert.ok(Math.abs(actual[key]! - expected[key]!) <= 1e-9, `${expected.date}: ${key}`);
  }
});

for (const { hours, start, end, expectedDays, expectedHours } of [
  { hours: 7, start: "2026-01-05", end: "2026-08-03", expectedDays: undefined, expectedHours: undefined },
  { hours: 8, start: "2026-01-06", end: "2026-01-08", expectedDays: 3, expectedHours: [2.67, 2.67, 2.66] },
  { hours: 0.05, start: "2026-01-05", end: "2026-01-19", expectedDays: 10, expectedHours: [0.01, 0.01, 0.01, 0.01, 0.01] },
]) test(`${hours}時間を固定期間の営業日にセント単位で均等配分し、再計算後も進捗・残り・状態を保つ`, async () => {
  await importRows([["タスク名", "予定", "実績", "残", "実績開始日", "実績終了日"],
    ["均等", "8", String(hours), "0", start, end]]);
  const state = useStore.getState();
  const days: string[] = [];
  for (const date = parseLocalDate(start); toLocalDateStr(date) <= end; date.setDate(date.getDate() + 1)) {
    if (isWorkingDay(date)) days.push(toLocalDateStr(date));
  }
  if (expectedDays !== undefined) assert.equal(days.length, expectedDays);
  else assert.ok(days.length >= 135 && days.length <= 145);
  const cents = Math.round(hours * 100);
  const expected = days.map((date, index) => [date, (Math.floor(cents / days.length) + (index < cents % days.length ? 1 : 0)) / 100] as const)
    .filter(([, hours]) => hours > 0);
  assert.deepEqual(state.dailyLogs.map(log => [log.date, log.hours]), expected);
  if (expectedHours) assert.deepEqual(state.dailyLogs.map(log => log.hours), expectedHours);
  assert.ok(state.dailyLogs.every(log => log.hours > 0 && Math.round(log.hours * 100) / 100 === log.hours));
  assert.equal(state.dailyLogs.reduce((sum, log) => sum + Math.round(log.hours * 100), 0), cents);
  assert.ok(Math.abs(state.dailyLogs.reduce((sum, log) => sum + log.hours, 0) - hours) < 1e-9);
  assert.ok(Math.max(...state.dailyLogs.map(log => Math.round(log.hours * 100))) - Math.min(...state.dailyLogs.map(log => Math.round(log.hours * 100))) <= 1);
  assert.equal(state.tasks[0].actualDuration, hours);
  const status = () => useStore.getState().tasks.map(task => [task.progress, task.remainingDuration, task.status]);
  const before = status();
  state.addDailyLog(state.tasks[0].id, "2026-08-04", 1, 0);
  const added = useStore.getState().dailyLogs.find(log => log.date === "2026-08-04")!;
  state.deleteDailyLog(added.id);
  // 削除自体では通常タスクを再計算しないため、既存ログの更新で再計算を通す。
  const log = state.dailyLogs[0];
  state.updateDailyLogById(log.id, log.hours, 0);
  assert.deepEqual(status(), before);
});

for (const quantity of [false, true]) for (const [actual, start, expectedHours] of [
  [8, "2026-11-20", [1.15, 1.15, 1.14, 1.14, 1.14, 1.14, 1.14]],
  [0.3, "2026-11-27", [0.1, 0.1, 0.1]],
] as const) test(`実績${actual}・件数管理${quantity}: 取り込みとログ追加・削除後の実績と残りに誤差を残さない`, async () => {
  mock.timers.setTime(new Date(2026, 11, 1).getTime());
  await importRows([["タスク名", "予定", "実績", "実績開始日", "量"],
    ["端数再現", "16", String(actual), start, quantity ? "60件" : ""]]);
  const state = useStore.getState();
  const imported = state.tasks[0];
  assert.equal(imported.actualDuration, actual);
  assert.deepEqual(state.dailyLogs.map(log => log.hours), expectedHours);
  const expectedRemaining = quantity ? 16 : actual === 8 ? 8 : 15.7;
  assert.equal(remainingForDate(imported, "2026-12-01", state.dailyLogs, state.taskStatusLogs), expectedRemaining);
  if (!quantity && actual === 8) {
    assert.equal(remainingForDate(imported, "2026-11-30", state.dailyLogs, state.taskStatusLogs), 9.14);
    assert.equal(remainingForDate(imported, "2026-12-02", state.dailyLogs, state.taskStatusLogs), 8);
  }
  assert.equal(getHistoricalTaskMetrics(imported, "2026-12-01", state.tasks, state.dailyLogs, state.taskStatusLogs).actual, actual);
  const log = state.dailyLogs[0];
  state.updateDailyLogById(log.id, log.hours, 0);
  assert.equal(useStore.getState().tasks[0].actualDuration, actual);
  assert.equal(useStore.getState().tasks[0].remainingDuration, expectedRemaining);
  state.addDailyLog(imported.id, "2026-12-02", 0.1, 8);
  assert.equal(useStore.getState().tasks[0].actualDuration, actual === 8 ? 8.1 : 0.4);
  if (!quantity) assert.equal(useStore.getState().tasks[0].remainingDuration, actual === 8 ? 7.9 : 15.6);
  const added = useStore.getState().dailyLogs.find(log => log.date === "2026-12-02")!;
  state.removeDailyLogById(added.id);
  assert.equal(useStore.getState().tasks[0].actualDuration, actual);
  assert.equal(useStore.getState().tasks[0].remainingDuration, expectedRemaining);
});

test("ログ・状態履歴のない再計算と見積・状態変更でも保存する残りを丸める", async () => {
  mock.timers.setTime(new Date(2026, 11, 1).getTime());
  await importRows([["タスク名", "予定", "実績"], ["小数", "0.4", "0.1"]]);
  const state = useStore.getState();
  const id = state.tasks[0].id;
  state.updateTask(id, { duration: 0.4 });
  assert.equal(useStore.getState().tasks[0].remainingDuration, 0.3);
  state.updateTask(id, { status: "todo" });
  assert.equal(useStore.getState().tasks[0].remainingDuration, 0.3);
  useStore.setState({ dailyLogs: [], taskStatusLogs: [] });
  for (const date of ["2026-11-27", "2026-11-30", "2026-12-01"]) state.addDailyLog(id, date, 0.1, 8);
  assert.equal(useStore.getState().tasks[0].actualDuration, 0.3);
  assert.equal(useStore.getState().tasks[0].remainingDuration, 0.1);
});

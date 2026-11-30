import assert from "node:assert/strict";
import test from "node:test";
import { parseTaskImportTsv } from "./taskImport.ts";
import { useStore } from "./store.ts";
import { toLocalDateStr } from "./todayTasks.ts";

const tsv = (...rows: string[][]): string => rows.map((row) => row.join("\t")).join("\n");

const reset = () => useStore.setState({
  tasks: [], resources: [], dailyLogs: [], taskStatusLogs: [],
  projectStartDate: new Date(2026, 10, 30),
});

test("取り込んだ開始日・終了日は、WBSの手入力と同じローカル日付で入る", async () => {
  reset();
  const parsed = parseTaskImportTsv(tsv(
    ["No", "タスク名", "見積(h)", "開始日", "終了日"],
    ["1", "設計", "16", "2026/12/7", "2026/12/9"],
    ["1.1", "画面設計", "8", "2026/12/8", "2026/12/9"],
  ));
  await useStore.getState().importTaskRows(parsed.rows, "replace", parsed.durationIssues);

  const [parent, child] = useStore.getState().tasks;
  // 親の日付は子から決まるため取り込まない。
  assert.equal(parent.manualStartDate, undefined);
  assert.equal(parent.manualEndDate, undefined);
  assert.deepEqual(child.manualStartDate, new Date(2026, 11, 8));
  assert.deepEqual(child.manualEndDate, new Date(2026, 11, 10));
  assert.equal(toLocalDateStr(child.earlyStart!), "2026-12-08");
});

test("取り込んだ残工数から進捗・状態・状態ログを作り、追加では既存のログを残す", async () => {
  reset();
  const first = parseTaskImportTsv(tsv(
    ["タスク名", "見積(h)", "実績(h)", "残(h)"],
    ["設計", "16", "4", "12"],
    ["実装", "8", "8", "4"],
    ["試験", "8", "", "0"],
    ["移行", "8", "2", ""],
  ));
  await useStore.getState().importTaskRows(first.rows, "replace", first.durationIssues);

  const state = useStore.getState();
  assert.deepEqual(
    state.tasks.map((task) => [task.name, task.remainingDuration, task.progress, task.status]),
    [["設計", 12, 25, "in_progress"], ["実装", 4, 67, "in_progress"], ["試験", 0, 100, "done"], ["移行", 6, 25, "in_progress"]],
  );
  assert.deepEqual(
    state.taskStatusLogs.map((log) => [state.tasks.find((task) => task.id === log.taskId)?.name, log.remainingDuration, log.progress]),
    [["設計", 12, 25], ["実装", 4, 67], ["試験", 0, 100]],
  );

  const second = parseTaskImportTsv(tsv(["タスク名", "見積(h)", "残工数"], ["追加", "8", "3"]));
  await useStore.getState().importTaskRows(second.rows, "append", second.durationIssues);
  assert.equal(useStore.getState().taskStatusLogs.length, 4);
  assert.equal(useStore.getState().tasks.at(-1)?.remainingDuration, 3);
});

test("件数のある作業でも、取り込んだ残工数を件数からの計算で上書きしない", async () => {
  reset();
  const parsed = parseTaskImportTsv(tsv(["タスク名", "見積(h)", "量", "残(h)"], ["試験", "10", "60件", "7"]));
  await useStore.getState().importTaskRows(parsed.rows, "replace", parsed.durationIssues);

  const [task] = useStore.getState().tasks;
  assert.equal(task.remainingDuration, 7);
  assert.equal(task.remainingOverridden, true);
});

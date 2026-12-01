import assert from "node:assert/strict";
import test from "node:test";
import {
  TASK_TSV_HEADER,
  buildTaskTsv,
  buildTaskTsvFileName,
} from "./taskTsv.ts";
import { parseTaskImportTsv } from "./taskImport.ts";
import type { Resource, Task } from "./types.ts";

const createTask = (overrides: Partial<Task> = {}): Task => ({
  id: "task-1",
  name: "タスク",
  duration: 8,
  status: "todo",
  type: "regular",
  predecessors: [],
  progress: 0,
  ...overrides,
});

const createResource = (overrides: Partial<Resource> = {}): Resource => ({
  id: "resource-1",
  name: "担当者",
  capacity: 8,
  ...overrides,
});

test("取り込み側と同じ9列のヘッダーだけを空タスクでも出力する", () => {
  const expectedHeader = [
    "No",
    "タスク名",
    "予定(h)",
    "実績(h)",
    "親No",
    "先行No",
    "担当者",
    "実績開始日",
    "実績終了日",
  ];

  assert.deepEqual(TASK_TSV_HEADER, expectedHeader);
  assert.equal(buildTaskTsv([], []), expectedHeader.join("\t"));
});

test("親子と論理先行関係を出力順の連番で出力する", () => {
  const output = buildTaskTsv(
    [
      createTask({ id: "parent", name: "親", resourceId: "alice" }),
      createTask({
        id: "child",
        name: "子",
        duration: 4,
        actualDuration: 2,
        parentId: "parent",
        predecessors: ["parent"],
        resourceId: "bob",
      }),
      createTask({
        id: "successor",
        name: "後続",
        duration: 1,
        predecessors: ["parent", "child"],
      }),
    ],
    [
      createResource({ id: "alice", name: "Alice" }),
      createResource({ id: "bob", name: "Bob" }),
    ],
  );

  assert.equal(
    output,
    [
      TASK_TSV_HEADER.join("\t"),
      "1\t親\t8\t0\t\t\tAlice\t\t",
      "2\t子\t4\t2\t1\t1\tBob\t\t",
      "3\t後続\t1\t0\t\t1,2\t\t\t",
    ].join("\n"),
  );
});

test("resourcePredecessorsは先行Noに出力しない", () => {
  const output = buildTaskTsv(
    [
      createTask({ id: "logical-predecessor", name: "論理先行" }),
      createTask({ id: "resource-predecessor", name: "資源先行" }),
      createTask({
        id: "target",
        name: "対象",
        predecessors: ["logical-predecessor"],
        resourcePredecessors: ["resource-predecessor"],
      }),
    ],
    [],
  );

  assert.equal(output.split("\n")[3].split("\t")[5], "1");
});

test("バッファタスクを除外し、残るタスクの連番と先行Noを詰める", () => {
  const output = buildTaskTsv(
    [
      createTask({ id: "first", name: "先行" }),
      createTask({
        id: "project-buffer",
        name: "プロジェクトバッファ",
        type: "project_buffer",
      }),
      createTask({
        id: "feeding-buffer",
        name: "合流バッファ",
        type: "feeding_buffer",
      }),
      createTask({
        id: "last",
        name: "後続",
        predecessors: ["first", "project-buffer", "feeding-buffer"],
      }),
    ],
    [],
  );

  assert.equal(
    output,
    [
      TASK_TSV_HEADER.join("\t"),
      "1\t先行\t8\t0\t\t\t\t\t",
      "2\t後続\t8\t0\t\t1\t\t\t",
    ].join("\n"),
  );
});

test("親が除外されたバッファタスクの場合は親Noを空欄にする", () => {
  const output = buildTaskTsv(
    [
      createTask({ id: "child", name: "子", parentId: "project-buffer" }),
      createTask({
        id: "project-buffer",
        type: "project_buffer",
        name: "プロジェクトバッファ",
      }),
    ],
    [],
  );

  assert.equal(output.split("\n")[1].split("\t")[4], "");
});

test("存在しない先行タスクの参照を先行Noから除外する", () => {
  const output = buildTaskTsv(
    [
      createTask({
        id: "task",
        predecessors: ["missing-task"],
      }),
    ],
    [],
  );

  assert.equal(output.split("\n")[1].split("\t")[5], "");
});

test("実績未設定は0、担当者未割当は空欄で出力する", () => {
  const output = buildTaskTsv([createTask({ actualDuration: undefined })], []);
  const row = output.split("\n")[1].split("\t");

  assert.equal(row[3], "0");
  assert.equal(row[6], "");
});

test("タスク名のタブ・改行・復帰を半角スペースにして9列を保つ", () => {
  const output = buildTaskTsv(
    [createTask({ name: "設計\tレビュー\r\n完了\r確認" })],
    [],
  );
  const lines = output.split("\n");
  const row = lines[1].split("\t");

  assert.equal(lines.length, 2);
  assert.equal(row.length, 9);
  assert.equal(row[1], "設計 レビュー 完了 確認");
});

test("ローカル時刻からタスクTSVファイル名を生成する", () => {
  const now = new Date(2026, 7, 22, 14, 35);

  assert.equal(
    buildTaskTsvFileName("サンプル計画", now),
    "ccpm-tasks-サンプル計画-20260822-1435.tsv",
  );
});

test("空または使用できない文字だけのプロジェクト名をファイル名で安全に扱う", () => {
  const now = new Date(2026, 7, 22, 14, 35);

  assert.equal(
    buildTaskTsvFileName("", now),
    "ccpm-tasks-project-20260822-1435.tsv",
  );
  assert.equal(
    buildTaskTsvFileName("開発/計画:*?\"<>|\\\u0000", now),
    "ccpm-tasks-開発計画-20260822-1435.tsv",
  );
});

test("自動と手動の実績日付を出力し、見出しで再取り込みできる", () => {
  const tasks = [
    createTask({ id: "a", status: "done", actualDuration: 8 }),
    createTask({ id: "b", actualStartDate: "2026-11-28" }),
  ];
  const logs = [{ id: "w", taskId: "a", date: "2026-11-30", hours: 8 }];
  const output = buildTaskTsv(tasks, [], logs);
  const parsed = parseTaskImportTsv(output);
  assert.equal(parsed.mappedByHeader, true);
  assert.deepEqual(parsed.rows.map(row => [row.actualStartDate, row.actualEndDate]),
    [["2026-11-30", "2026-11-30"], ["2026-11-28", undefined]]);
});

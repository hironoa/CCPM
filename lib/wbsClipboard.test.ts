import assert from "node:assert/strict";
import test from "node:test";
import {
  buildWbsPasteCells,
  applyWbsCellValues,
  parseWbsStatusAndActualDate,
  getWbsClearUpdates,
  resolveAssigneePaste,
  resolveProgressForStatus,
  resolveStatusPaste,
} from "./wbsClipboard.ts";
import type { Task } from "./types.ts";
import { TASK_STATUS_LABEL } from "./taskStatus.ts";

const resources = [
  { id: "r1", name: "山田" },
  { id: "r2", name: "佐藤" },
];

test("担当者名と完全一致するresourceIdを返す", () => {
  assert.equal(resolveAssigneePaste("山田", resources), "r1");
});

test("空欄または未割当は担当解除として解決する", () => {
  assert.equal(resolveAssigneePaste("", resources), undefined);
  assert.equal(resolveAssigneePaste("未割当", resources), undefined);
});

test("存在しない担当者名は変更対象にしない", () => {
  assert.equal(resolveAssigneePaste("鈴木", resources), null);
});

test("ステータスラベルを対応するステータスへ解決する", () => {
  assert.equal(resolveStatusPaste("未着手"), "todo");
  assert.equal(resolveStatusPaste("進行中"), "in_progress");
  assert.equal(resolveStatusPaste("保留/待ち"), "on_hold");
  assert.equal(resolveStatusPaste("完了"), "done");
});

test("前後の空白を含むステータスラベルを解決する", () => {
  assert.equal(resolveStatusPaste("  保留/待ち  "), "on_hold");
});

test("空欄または認識できないステータスは変更対象にしない", () => {
  assert.equal(resolveStatusPaste(""), null);
  assert.equal(resolveStatusPaste("   "), null);
  assert.equal(resolveStatusPaste("あああ"), null);
});

test("完了と未着手は現在値に関わらず進捗を確定する", () => {
  for (const currentProgress of [0, 40, 100]) {
    assert.equal(resolveProgressForStatus("done", currentProgress), 100);
    assert.equal(resolveProgressForStatus("todo", currentProgress), 0);
  }
});

test("保留は現在の進捗を維持する", () => {
  assert.equal(resolveProgressForStatus("on_hold", 40), 40);
});

test("進行中は未着手または完了からだけ進捗50へ移す", () => {
  assert.equal(resolveProgressForStatus("in_progress", 0), 50);
  assert.equal(resolveProgressForStatus("in_progress", 100), 50);
  assert.equal(resolveProgressForStatus("in_progress", 40), 40);
});

test("ステータスラベルは貼り付け解決で往復する", () => {
  const statuses = ["todo", "in_progress", "on_hold", "done"] as const;
  for (const status of statuses) {
    assert.equal(resolveStatusPaste(TASK_STATUS_LABEL[status]), status);
  }
});

test("Deleteは解除できる列だけを更新し、残工数は見積から実績を引いた数値へ戻す", () => {
  const task = { duration: 16, actualDuration: 6 };
  assert.deepEqual(getWbsClearUpdates(["predecessors", "assignee", "startDate", "endDate", "remainingDuration"], task), {
    predecessors: [], resourceId: undefined, manualStartDate: undefined,
    manualEndDate: undefined, remainingDuration: 10,
  });
  assert.deepEqual(task, { duration: 16, actualDuration: 6 });
});
test("実績が未設定なら残工数を見積へ戻す", () => {
  assert.deepEqual(getWbsClearUpdates(["remainingDuration"], { duration: 8 }), { remainingDuration: 8 });
});
test("実績が見積を超えている場合は残工数を0へ戻す", () => {
  assert.deepEqual(getWbsClearUpdates(["remainingDuration"], { duration: 8, actualDuration: 10 }), { remainingDuration: 0 });
});
test("名前・見積・実績・進捗・状態・操作はDeleteで変更しない", () => {
  assert.deepEqual(getWbsClearUpdates(["name", "duration", "actualDuration", "progress", "status", "actions"], { duration: 8 }), {});
  assert.deepEqual(getWbsClearUpdates([], { duration: 8 }), {});
  assert.deepEqual(getWbsClearUpdates(["duration", "assignee"], { duration: 8 }), { resourceId: undefined });
});

for (const [overrides, expected] of [
  [{ duration: 16, actualDuration: 4 }, 12],
  [{ duration: 16 }, 14],
  [{ actualDuration: 20 }, 0],
] as const) {
  test(`残工数リセットは今回の更新${JSON.stringify(overrides)}を重ねて${expected}にする`, () => {
    const task = { duration: 8, actualDuration: 2 };
    assert.deepEqual(getWbsClearUpdates(["remainingDuration"], task, overrides), { remainingDuration: expected });
    assert.deepEqual(task, { duration: 8, actualDuration: 2 });
  });
}
test("残工数リセットは更新値の列順に依存せず、明示的な実績0も使う", () => {
  const task = { duration: 8, actualDuration: 2 };
  const forward = { duration: 16, actualDuration: 4 };
  const reverse = { actualDuration: 4, duration: 16 };
  assert.deepEqual(getWbsClearUpdates(["remainingDuration"], task, forward), getWbsClearUpdates(["remainingDuration"], task, reverse));
  assert.deepEqual(getWbsClearUpdates(["remainingDuration"], task, { actualDuration: 0 }), { remainingDuration: 8 });
});

test("A・空行・Bを行2から貼ると元の行番号のまま行2と行4だけを対象にする", () => {
  assert.deepEqual(buildWbsPasteCells("A\n\nB", 2, 3), {
    cells: [{ row: 2, col: 3, value: "A" }, { row: 4, col: 3, value: "B" }], allowNewRows: true,
  });
});
test("貼り付けの末尾改行は行を増やさない", () => {
  assert.deepEqual(buildWbsPasteCells("A\nB\n", 2, 0), buildWbsPasteCells("A\nB", 2, 0));
  assert.deepEqual(buildWbsPasteCells("A\n\n", 2, 0), buildWbsPasteCells("A", 2, 0));
});
test("表の末尾を超える空白だけの1セル行には新規タスク用のセルを作らない", () => {
  const { cells } = buildWbsPasteCells("A\n \n\n", 2, 0);
  assert.deepEqual(cells, [{ row: 2, col: 0, value: "A" }]);
  assert.deepEqual(cells.filter((cell) => cell.row >= 3), []);
});
test("複数列の空セルは除外せず、列位置も保つ", () => {
  assert.deepEqual(buildWbsPasteCells("A\t\n\t\nB\tC", 2, 1).cells, [
    { row: 2, col: 1, value: "A" }, { row: 2, col: 2, value: "" },
    { row: 3, col: 1, value: "" }, { row: 3, col: 2, value: "" },
    { row: 4, col: 1, value: "B" }, { row: 4, col: 2, value: "C" },
  ]);
});
test("単一値の範囲貼り付けは末尾改行付きでも既存行だけを対象にする", () => {
  assert.deepEqual(buildWbsPasteCells("A\n", 2, 1, { top: 2, bottom: 3, left: 1, right: 2 }), {
    cells: [{ row: 2, col: 1, value: "A" }, { row: 2, col: 2, value: "A" },
      { row: 3, col: 1, value: "A" }, { row: 3, col: 2, value: "A" }], allowNewRows: false,
  });
});
test("単一の空値を範囲へ貼る経路では空行除外を適用しない", () => {
  assert.deepEqual(buildWbsPasteCells(" ", 2, 1, { top: 2, bottom: 3, left: 1, right: 1 }), {
    cells: [{ row: 2, col: 1, value: " " }, { row: 3, col: 1, value: " " }], allowNewRows: false,
  });
});

const pasteTask = (status: Task["status"]): Task => ({ id: "a", name: "先", type: "regular", duration: 8,
  predecessors: [], status, progress: status === "done" ? 100 : 0 });
const pasteRow = (columns: string[], values: string[], task?: Task, isParent = false): Partial<Task> => {
  const updates: Partial<Task> = task ? {} : { type: "regular" };
  const { cells } = buildWbsPasteCells(values.join("\t"), 0, 0);
  applyWbsCellValues(cells.map(cell => ({ column: columns[cell.col], value: cell.value })), (column, value) => {
    if (column === "name") updates.name = value;
    else parseWbsStatusAndActualDate(column, value, updates, task, isParent);
  });
  return updates;
};
test("完了行から未完了行への貼り付け・フィルで実績終了日を写す", () => {
  const updates = pasteRow(["name", "actualStartDate", "actualEndDate", "progress", "status"],
    ["コピー元", "2026-11-28", "2026-11-30", "100", "完了"], pasteTask("todo"));
  assert.deepEqual(updates, { name: "コピー元", actualStartDate: "2026-11-28", actualEndDate: "2026-11-30", progress: 100, status: "done" });
});
test("実績日付・状態・進捗の表示列を並べ替えても行更新は同じ", () => {
  const columns = ["actualEndDate", "progress", "status"];
  const values = ["2026-11-30", "100", "完了"];
  const expected = pasteRow(columns, values, pasteTask("todo"));
  for (const order of [[2, 0, 1], [1, 2, 0], [0, 2, 1], [2, 1, 0]]) {
    assert.deepEqual(pasteRow(order.map(i => columns[i]), order.map(i => values[i]), pasteTask("todo")), expected);
  }
});
test("未完了行を完了行へ貼る場合は実績終了日を含めない", () => {
  for (const [progress, status] of [["0", "未着手"], ["50", "進行中"]]) {
    const updates = pasteRow(["actualEndDate", "progress", "status"], ["2026-11-30", progress, status], pasteTask("done"));
    assert.equal(Object.hasOwn(updates, "actualEndDate"), false);
    assert.notEqual(updates.status, "done");
  }
});
test("不正な実績日付でも同じ行の他の列を残す", () => {
  const updates = pasteRow(["name", "actualStartDate", "actualEndDate", "progress"],
    ["変更名", "不正", "2026-02-30", "100"], pasteTask("todo"));
  assert.deepEqual(updates, { name: "変更名", progress: 100 });
});
test("状態列がなくても進捗100%への貼り付けで実績終了を許可する", () => {
  assert.deepEqual(pasteRow(["actualEndDate", "progress"], ["2026-11-30", "100"], pasteTask("todo")),
    { progress: 100, actualEndDate: "2026-11-30" });
  assert.deepEqual(pasteRow(["actualEndDate", "progress"], ["2026-11-30", "50"], pasteTask("done")), { progress: 50 });
});

for (const [columns, values] of [
  [["actualStartDate", "actualEndDate", "status"], ["2026-11-28", "2026-11-30", "完了"]],
  [["actualEndDate", "actualStartDate", "progress"], ["2026-11-30", "2026-11-28", "100"]],
]) test(`新規行も解決済みの完了状態で実績日付を受け取る: ${columns}`, () => {
  const updates = pasteRow(columns, values);
  assert.equal(updates.actualStartDate, "2026-11-28");
  assert.equal(updates.actualEndDate, "2026-11-30");
});
test("新規未完了行は実績開始だけを受け取り、保留は同じ行の進捗を保つ", () => {
  const updates = pasteRow(["actualStartDate", "actualEndDate", "progress", "status"],
    ["2026-11-28", "2026-11-30", "40", "保留/待ち"]);
  assert.deepEqual(updates, { type: "regular", status: "on_hold", progress: 40, actualStartDate: "2026-11-28" });
});
test("親・バッファの実績日付を無視し、他の列の解析は維持する", () => {
  for (const [task, parent] of [[pasteTask("done"), true], [{ ...pasteTask("done"), type: "feeding_buffer" as const }, false],
    [{ ...pasteTask("done"), type: "project_buffer" as const }, false]] as const) {
    assert.deepEqual(pasteRow(["name", "actualStartDate", "actualEndDate"], ["変更", "2026-11-28", "2026-11-30"], task, parent), { name: "変更" });
  }
});
test("空の日付セルは上書き解除、未完了の終了セルは何もしない", () => {
  assert.deepEqual(pasteRow(["actualStartDate", "actualEndDate"], ["", ""], pasteTask("done")),
    { actualStartDate: undefined, actualEndDate: undefined });
  assert.deepEqual(pasteRow(["actualStartDate", "actualEndDate"], ["", ""], pasteTask("todo")), { actualStartDate: undefined });
});
test("実績日付の単一列貼り付けは複数行の空欄も消去セルとして保つ", () => {
  assert.deepEqual(buildWbsPasteCells("2026-11-28\n\n\n", 2, 1, null, true).cells, [
    { row: 2, col: 1, value: "2026-11-28" }, { row: 3, col: 1, value: "" }, { row: 4, col: 1, value: "" },
  ]);
  assert.deepEqual(buildWbsPasteCells("\n", 2, 1, null, true).cells, [{ row: 2, col: 1, value: "" }]);
});
test("Deleteは通常完了行の日付だけを解除し、未完了の終了・バッファは無視する", () => {
  const columns = ["actualStartDate", "actualEndDate", "assignee"];
  assert.deepEqual(getWbsClearUpdates(columns, pasteTask("done")), { actualStartDate: undefined, actualEndDate: undefined, resourceId: undefined });
  assert.deepEqual(getWbsClearUpdates(columns, pasteTask("todo")), { actualStartDate: undefined, resourceId: undefined });
  assert.deepEqual(getWbsClearUpdates(columns, { ...pasteTask("done"), type: "feeding_buffer" }), { resourceId: undefined });
});

import assert from "node:assert/strict";
import test from "node:test";
import {
  buildWbsPasteCells,
  getWbsClearUpdates,
  resolveAssigneePaste,
  resolveProgressForStatus,
  resolveStatusPaste,
} from "./wbsClipboard.ts";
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

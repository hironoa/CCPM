import assert from "node:assert/strict";
import test from "node:test";
import {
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

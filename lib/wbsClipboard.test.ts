import assert from "node:assert/strict";
import test from "node:test";
import { resolveAssigneePaste } from "./wbsClipboard.ts";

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

import assert from "node:assert/strict";
import { test } from "node:test";
import { filterAssignees, normalizeAssigneeName, resolveAssigneeDraft } from "./assigneeInput.ts";

const resources = [{ id: "a", name: "山田 太郎" }, { id: "b", name: "Ａｌｉｃｅ" }, { id: "c", name: "alice smith" }];

test("担当候補は部分一致・全半角・大小文字を正規化し、空なら全員", () => {
  assert.deepEqual(filterAssignees(resources, "田"), [resources[0]]);
  assert.deepEqual(filterAssignees(resources, "aLIＣＥ"), resources.slice(1));
  assert.deepEqual(filterAssignees(resources, ""), resources);
  assert.equal(normalizeAssigneeName(" ＡＢＣ "), "abc");
});
test("a: 明示候補は完全一致より優先し、未割当も選べる", () => {
  assert.deepEqual(resolveAssigneeDraft("Alice", resources, undefined, "c"), { kind: "assign", resourceId: "c" });
  assert.deepEqual(resolveAssigneeDraft("Alice", resources, "b", ""), { kind: "assign", resourceId: undefined });
  assert.deepEqual(resolveAssigneeDraft("", resources, undefined, "b"), { kind: "assign", resourceId: "b" });
});
test("b: 正規化後の完全一致を、候補一覧の順序より優先", () => {
  assert.deepEqual(resolveAssigneeDraft("alice", [...resources].reverse()), { kind: "assign", resourceId: "b" });
});
test("c: 完全一致がなければ部分一致の先頭", () => {
  assert.deepEqual(resolveAssigneeDraft("LIC", resources), { kind: "assign", resourceId: "b" });
});
test("d: 候補なしの非空入力は、表示名を保持して新規追加", () => {
  assert.deepEqual(resolveAssigneeDraft("  新しい人  ", resources), { kind: "create", name: "新しい人" });
});
test("e: 空文字と未割当は割当解除", () => {
  for (const name of ["", "  ", "未割当"]) assert.deepEqual(resolveAssigneeDraft(name, resources, "a"), { kind: "assign", resourceId: undefined });
});
test("現在の担当と同じなら変更なし（候補選択・完全一致・未割当）", () => {
  assert.deepEqual(resolveAssigneeDraft("alice", resources, "b"), { kind: "unchanged" });
  assert.deepEqual(resolveAssigneeDraft("他の入力", resources, "b", "b"), { kind: "unchanged" });
  assert.deepEqual(resolveAssigneeDraft("", resources), { kind: "unchanged" });
});

test("完全一致モードでは部分一致の担当に割り当てず、新規追加する", () => {
  const people = [{ id: "sato-taro", name: "佐藤太郎" }];
  assert.deepEqual(resolveAssigneeDraft("佐藤", people, undefined, null, { exactOnly: true }), { kind: "create", name: "佐藤" });
  assert.deepEqual(resolveAssigneeDraft("佐藤", people), { kind: "assign", resourceId: "sato-taro" });
});
test("完全一致モードも全半角・大小文字を正規化し、同じ担当なら変更なし", () => {
  assert.deepEqual(resolveAssigneeDraft("alice", resources, undefined, null, { exactOnly: true }), { kind: "assign", resourceId: "b" });
  assert.deepEqual(resolveAssigneeDraft("ＡＬＩＣＥ", resources, "b", null, { exactOnly: true }), { kind: "unchanged" });
});
test("完全一致モードの空文字と未割当は担当解除", () => {
  for (const name of ["", "  ", "未割当"]) {
    assert.deepEqual(resolveAssigneeDraft(name, resources, "a", null, { exactOnly: true }), { kind: "assign", resourceId: undefined });
  }
});

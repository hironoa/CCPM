import assert from "node:assert/strict";
import test from "node:test";
import { selectTopmostTasks } from "./wbsSelection.ts";

const tasks = [
  { id: "A", parentId: undefined },
  { id: "B", parentId: "A" },
  { id: "C", parentId: "B" },
  { id: "B1", parentId: "A" },
  { id: "B2", parentId: "A" },
];
for (const [selected, expected] of [
  [["B", "C"], ["B"]],
  [["A", "C"], ["A"]],
  [["B1", "B2"], ["B1", "B2"]],
  [["C"], ["C"]],
  [["missing", "C"], ["C"]],
  [["missing"], []],
  [["C", "A"], ["A"]],
  [["B2", "B1", "B2"], ["B2", "B1"]],
] as const) {
  test(`選択${selected.join(",")}の最上位行は${expected.join(",")}`, () => {
    assert.deepEqual(selectTopmostTasks(tasks, selected).map((task) => task.id), expected);
  });
}
test("親が循環していても探索を終了する", () => {
  const cyclic = [{ id: "A", parentId: "B" }, { id: "B", parentId: "A" }];
  assert.deepEqual(selectTopmostTasks(cyclic, ["A"]), [cyclic[0]]);
  assert.deepEqual(selectTopmostTasks(cyclic, ["A", "B"]), []);
  const self = [{ id: "S", parentId: "S" }];
  assert.deepEqual(selectTopmostTasks(self, ["S"]), self);
});
test("親が見つからない行を処理でき、入力配列を変更しない", () => {
  const orphan = [{ id: "child", parentId: "missing" }];
  const before = structuredClone(orphan);
  assert.deepEqual(selectTopmostTasks(orphan, ["missing", "child"]), orphan);
  assert.deepEqual(orphan, before);
});

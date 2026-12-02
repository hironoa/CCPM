import assert from "node:assert/strict";
import test from "node:test";
import { getParentTaskIds } from "./taskHierarchy.ts";

test("全階層の親IDを重複なく拾い、末端と親なしを除外する", () => {
  const tasks = [
    { id: "root" }, { id: "parent", parentId: "root" },
    { id: "leaf", parentId: "parent" }, { id: "sibling", parentId: "parent" },
    { id: "alone" },
  ];
  const parents = getParentTaskIds(tasks);
  assert.deepEqual([...parents], ["root", "parent"]);
  assert.deepEqual(tasks.filter(task => !parents.has(task.id)).map(task => task.id), ["leaf", "sibling", "alone"]);
  assert.deepEqual([...getParentTaskIds([])], []);
});

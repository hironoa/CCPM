import assert from "node:assert/strict";
import test from "node:test";
import { getParentPath, getShortParentPath, getShortTaskPathName, getTaskPathName } from "./taskPath.ts";

const tasks = [
  { id: "a", name: "画面A" },
  { id: "a1", name: "詳細", parentId: "a" },
  { id: "a11", name: "設計", parentId: "a1" },
  { id: "b", name: "画面B" },
  { id: "b1", name: "設計", parentId: "b" },
];

test("親が無い作業は名前だけ", () => {
  assert.equal(getParentPath(tasks[0], tasks), "");
  assert.equal(getTaskPathName(tasks[0], tasks), "画面A");
});

test("同じ名前の作業を親の名前で見分けられる", () => {
  assert.equal(getTaskPathName(tasks[2], tasks), "画面A › 詳細 › 設計");
  assert.equal(getTaskPathName(tasks[4], tasks), "画面B › 設計");
  assert.equal(getParentPath(tasks[2], tasks), "画面A › 詳細");
});

test("親が見つからない・循環している場合はそこで打ち切る", () => {
  assert.equal(getTaskPathName({ id: "x", name: "孤児", parentId: "none" }, tasks), "孤児");
  const loop = [{ id: "p", name: "P", parentId: "q" }, { id: "q", name: "Q", parentId: "p" }];
  assert.equal(getTaskPathName(loop[0], loop), "Q › P");
});

test("親が3段以上なら最上位と直近の親だけを残して途中を省く", () => {
  const deep = [
    { id: "p1", name: "製品" },
    { id: "p2", name: "画面A", parentId: "p1" },
    { id: "p3", name: "一覧", parentId: "p2" },
    { id: "p4", name: "詳細", parentId: "p3" },
    { id: "t", name: "設計", parentId: "p4" },
  ];
  assert.equal(getShortParentPath(deep[4], deep), "製品 › … › 詳細");
  assert.equal(getShortTaskPathName(deep[4], deep), "製品 › … › 詳細 › 設計");
  assert.equal(getTaskPathName(deep[4], deep), "製品 › 画面A › 一覧 › 詳細 › 設計");
});

test("親が2段までなら省かない", () => {
  assert.equal(getShortParentPath(tasks[2], tasks), "画面A › 詳細");
  assert.equal(getShortTaskPathName(tasks[2], tasks), "画面A › 詳細 › 設計");
  assert.equal(getShortTaskPathName(tasks[0], tasks), "画面A");
});

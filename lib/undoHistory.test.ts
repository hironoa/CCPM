import assert from "node:assert/strict";
import test from "node:test";
import { UndoHistory } from "./undoHistory.ts";

test("履歴を積み、戻し、やり直す", () => {
  const history = new UndoHistory<string>();
  assert.equal(history.undo("a"), undefined);
  assert.equal(history.redo("a"), undefined);
  history.push("a");
  history.push("b");
  assert.equal(history.canUndo, true);
  assert.equal(history.undo("c"), "b");
  assert.equal(history.undo("b"), "a");
  assert.equal(history.canUndo, false);
  assert.equal(history.canRedo, true);
  assert.equal(history.redo("a"), "b");
  assert.equal(history.redo("b"), "c");
  assert.equal(history.canRedo, false);
});

test("50件を超えたら最も古い履歴から捨てる", () => {
  const history = new UndoHistory<number>();
  for (let i = 0; i < 55; i += 1) history.push(i);
  for (let i = 54; i >= 5; i -= 1) assert.equal(history.undo(i + 1), i);
  assert.equal(history.canUndo, false);
  assert.equal(history.undo(5), undefined);
  for (let i = 6; i <= 55; i += 1) assert.equal(history.redo(i - 1), i);
  assert.equal(history.canRedo, false);
});

test("undo後の新しい変更はredoを消す", () => {
  const history = new UndoHistory<number>();
  history.push(1);
  history.undo(2);
  history.push(1);
  assert.equal(history.canRedo, false);
  assert.equal(history.redo(3), undefined);
  assert.equal(history.undo(3), 1);
});

test("呼び出し元の変更から履歴を隔離し、Dateを保持する", () => {
  const history = new UndoHistory<{ date: Date; names: string[] }>();
  const original = { date: new Date(2026, 0, 5), names: ["元"] };
  history.push(original);
  original.names[0] = "変更";
  original.date.setFullYear(2027);
  const restored = history.undo(original)!;
  assert.equal(restored.names[0], "元");
  assert.ok(restored.date instanceof Date);
  assert.equal(restored.date.getFullYear(), 2026);
  original.names[0] = "再変更";
  assert.equal(history.redo(restored)!.names[0], "変更");
});

test("clearは過去と未来を両方消す", () => {
  const history = new UndoHistory<number>();
  history.push(1);
  history.push(2);
  history.undo(3);
  history.clear();
  assert.equal(history.canUndo, false);
  assert.equal(history.canRedo, false);
});

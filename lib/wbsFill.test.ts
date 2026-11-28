import assert from "node:assert/strict";
import { test } from "node:test";
import { getFillRows } from "./wbsFill.ts";

test("1行を下方向へ繰り返す（Ctrl+D）", () => {
  assert.deepEqual(getFillRows(1, 1, 2, 4), [{ source: 1, target: 2 }, { source: 1, target: 3 }, { source: 1, target: 4 }]);
});
test("複数行を下へ周期的に繰り返し、端数も写す", () => {
  assert.deepEqual(getFillRows(2, 3, 4, 8).map((row) => row.source), [2, 3, 2, 3, 2]);
});
test("1行を上方向へ繰り返す", () => {
  assert.deepEqual(getFillRows(3, 3, 0, 2), [{ source: 3, target: 0 }, { source: 3, target: 1 }, { source: 3, target: 2 }]);
});
test("複数行を上方向へ逆算し、元の先頭につながる順にする", () => {
  assert.deepEqual(getFillRows(5, 7, 0, 4).map((row) => row.source), [6, 7, 5, 6, 7]);
});
test("範囲が元と重なる場合も元の行は変更対象にしない", () => {
  assert.deepEqual(getFillRows(2, 3, 1, 5), [{ source: 3, target: 1 }, { source: 2, target: 4 }, { source: 3, target: 5 }]);
  assert.deepEqual(getFillRows(2, 3, 2, 3), []);
  assert.deepEqual(getFillRows(3, 2, 0, 5), []);
});

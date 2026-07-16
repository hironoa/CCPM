import assert from "node:assert/strict";
import test from "node:test";

import { parseResourceCapacityDraft } from "./resourceCapacity.ts";

test("稼働時間の空欄は編集中の値として数値へ変換しない", () => {
  assert.equal(parseResourceCapacityDraft(""), null);
});

test("1以上の稼働時間だけを確定値として受け付ける", () => {
  assert.equal(parseResourceCapacityDraft("8"), 8);
  assert.equal(parseResourceCapacityDraft("0"), null);
  assert.equal(parseResourceCapacityDraft("-1"), null);
  assert.equal(parseResourceCapacityDraft("invalid"), null);
});

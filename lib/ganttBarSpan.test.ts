import assert from "node:assert/strict";
import test from "node:test";
import { getBarDaySpan, getDayIndex } from "./ganttBarSpan.ts";

const origin = new Date(2026, 10, 30);

test("半日の作業も、開始日の1日ぶんを占める", () => {
  assert.deepEqual(getBarDaySpan(new Date(2026, 10, 30, 0), new Date(2026, 10, 30, 12), origin), { start: 0, end: 1 });
});

test("昼から始まり翌日の昼に終わる作業は、両日を占める", () => {
  assert.deepEqual(getBarDaySpan(new Date(2026, 10, 30, 12), new Date(2026, 11, 1, 12), origin), { start: 0, end: 2 });
});

test("深夜0時ちょうどの終了は前日の終わりとして扱う", () => {
  assert.deepEqual(getBarDaySpan(new Date(2026, 11, 1), new Date(2026, 11, 3), origin), { start: 1, end: 3 });
});

test("基準日より前は負の番号になる", () => {
  assert.deepEqual(getBarDaySpan(new Date(2026, 10, 27, 12), new Date(2026, 10, 28), origin), { start: -3, end: -2 });
});

test("長さを決められないときは fallbackDays を切り上げる", () => {
  const at = new Date(2026, 11, 1, 12);
  assert.deepEqual(getBarDaySpan(at, at, origin), { start: 1, end: 1 });
  assert.deepEqual(getBarDaySpan(at, undefined, origin, 1.5), { start: 1, end: 3 });
  assert.deepEqual(getBarDaySpan(undefined, undefined, origin, 0.5), { start: 0, end: 1 });
});

test("夏時間の切り替えをまたいでも暦日で数える", () => {
  // TZ=America/Los_Angeles では 2026-03-08 が23時間、2026-11-01 が25時間。
  assert.equal(getDayIndex(new Date(2026, 2, 10, 23, 30), new Date(2026, 2, 6)), 4);
  assert.equal(getDayIndex(new Date(2026, 10, 3, 0, 30), new Date(2026, 9, 30)), 4);
  assert.equal(getDayIndex(new Date(2026, 9, 30), new Date(2026, 10, 3, 23)), -4);
});

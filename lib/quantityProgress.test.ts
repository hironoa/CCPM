import assert from "node:assert/strict";
import test from "node:test";
import { deriveQuantityRemaining, parseQuantityInput, quantityPace } from "./quantityProgress.ts";

for (const [name, done, total, actual, duration, expected] of [
  ["実績ペース", 24, 60, 4, 8, 6], ["実績なし", 24, 60, 0, 10, 6],
  ["0件", 0, 60, 4, 10, 10], ["全体に到達", 60, 60, 4, 10, 0],
  ["全体超過", 61, 60, 0, 10, 0], ["丸め", 3, 10, 1, 10, 2.33],
] as const) test(`残り時間: ${name}`, () => assert.equal(deriveQuantityRemaining(done, total, actual, duration), expected));
for (const total of [0, -1, NaN, Infinity, 1.5]) test(`不正な全体 ${total}`, () => {
  assert.equal(deriveQuantityRemaining(0, total, 1, 8), null);
});
for (const [text, expected] of [
  ["60", { quantityTotal: 60, quantityUnit: undefined }],
  ["60件", { quantityTotal: 60, quantityUnit: "件" }],
  ["60 テスト項目", { quantityTotal: 60, quantityUnit: "テスト項目" }],
  ["１２０ワーニング", { quantityTotal: 120, quantityUnit: "ワーニング" }],
  ["　", { quantityTotal: undefined, quantityUnit: undefined, quantityDone: undefined }],
] as const) test(`量の解釈: ${text}`, () => assert.deepEqual(parseQuantityInput(text), expected));
for (const text of ["0", "-60", "1.5", "1.5件", "件", "9007199254740992"]) test(`不正な量: ${text}`, () => assert.equal(parseQuantityInput(text), null));
test("ペースは0・1回の記録では出さず、未記録の日・時間だけのログを無視する", () => {
  assert.equal(quantityPace([]), null);
  assert.equal(quantityPace([{ date: "2026-01-01", quantityDone: 12 }]), null);
  assert.equal(quantityPace([{ date: "2026-01-01", quantityDone: 12 }, { date: "2026-01-02" }, { date: "2026-01-04", quantityDone: 24 }]), 4);
});
test("ペースは日付順に直近5区間だけを平均し、同日の再報告は最後を使う", () => {
  const logs = Array.from({ length: 7 }, (_, index) => ({ date: `2026-01-0${index + 1}`, quantityDone: index === 0 ? 0 : index * 10 + 100 }));
  assert.equal(quantityPace([...logs].reverse()), 10);
  assert.equal(quantityPace([{ date: "2026-01-01", quantityDone: 0 }, { date: "2026-01-02", quantityDone: 10 }, { date: "2026-01-02", quantityDone: 20 }]), 20);
});

import assert from "node:assert/strict";
import test from "node:test";
import { parseDurationInput } from "./durationInput.ts";

for (const hoursPerDay of [6, 8]) {
  for (const text of ["8", "8h", "8H", "8時間", " ８Ｈ　", "8 h"]) {
    test(`${text}は${hoursPerDay}時間/日でも8時間`, () => {
      assert.equal(parseDurationInput(text, hoursPerDay), 8);
    });
  }
  for (const [text, days] of [["2d", 2], ["2D", 2], ["1日", 1], ["0.5人日", 0.5], ["半日", 0.5], ["1.5 d", 1.5], ["　１．５　Ｄ　", 1.5], [".5d", 0.5]] as const) {
    test(`${text}を${hoursPerDay}時間/日で換算`, () => {
      assert.equal(parseDurationInput(text, hoursPerDay), days * hoursPerDay);
    });
  }
}
for (const text of ["", " ", "abc", "8hours", "2d4h", "1,5d", "1e3", "0x10", "0", "0h", "-1", "-2d", "Infinity", "NaN", "1..5", "1 2h", "９".repeat(400)]) {
  test(`${JSON.stringify(text).slice(0, 30)}は読み取れない`, () => {
    assert.equal(parseDurationInput(text, 8), null);
  });
}
test("小数第2位に丸め、丸め後0や非有限の換算結果を受け付けない", () => {
  assert.equal(parseDurationInput("1.235h", 8), 1.24);
  assert.equal(parseDurationInput("1.234h", 6), 1.23);
  assert.equal(parseDurationInput("1.005", 8), 1.01);
  assert.equal(parseDurationInput("0.001d", 6), 0.01);
  assert.equal(parseDurationInput("0.001h", 8), null);
  for (const hours of [0, -8, NaN, Infinity]) {
    assert.equal(parseDurationInput("2d", hours), null);
    assert.equal(parseDurationInput("半日", hours), null);
  }
});

for (const text of ["0", "0h", "0d", "０Ｈ", "0人日"]) {
  test(`${text}はallowZero指定時だけ0として受け付ける`, () => {
    for (const hoursPerDay of [6, 8]) {
      assert.equal(parseDurationInput(text, hoursPerDay, { allowZero: true }), 0);
      assert.equal(parseDurationInput(text, hoursPerDay), null);
      assert.equal(parseDurationInput(text, hoursPerDay, { allowZero: false }), null);
    }
  });
}
for (const text of ["-1", "-1h", "-1d", "-0.001h"]) {
  test(`${text}はallowZeroに関わらず拒否する`, () => {
    assert.equal(parseDurationInput(text, 8), null);
    assert.equal(parseDurationInput(text, 8, { allowZero: true }), null);
  });
}

import assert from "node:assert/strict";
import test from "node:test";
import { getDisplayEndDate } from "./endDateDisplay.ts";
import { formatPlanDate } from "./planSummary.ts";

for (const timezone of ["Asia/Tokyo", "America/Los_Angeles"]) {
  const cases = [
    { name: "0時ちょうど", parts: [2026, 11, 4, 0, 0, 0, 0], expected: [2026, 11, 3], label: "12月3日（木）" },
    { name: "0時から1ミリ秒後", parts: [2026, 11, 4, 0, 0, 0, 1], expected: [2026, 11, 4], label: "12月4日（金）" },
    { name: "0時から1秒後", parts: [2026, 11, 4, 0, 0, 1, 0], expected: [2026, 11, 4], label: "12月4日（金）" },
    { name: "0時から1分後", parts: [2026, 11, 4, 0, 1, 0, 0], expected: [2026, 11, 4], label: "12月4日（金）" },
    { name: "日中", parts: [2026, 11, 4, 12, 30, 0, 0], expected: [2026, 11, 4], label: "12月4日（金）" },
    { name: "月初の0時", parts: [2026, 11, 1, 0, 0, 0, 0], expected: [2026, 10, 30], label: "11月30日（月）" },
    { name: "年始の0時", parts: [2027, 0, 1, 0, 0, 0, 0], expected: [2026, 11, 31], label: "12月31日（木）" },
    { name: "夏時間終了翌日の0時も暦上の前日", parts: [2026, 10, 2, 0, 0, 0, 0], expected: [2026, 10, 1], label: "11月1日（日）" },
  ];
  for (const { name, parts, expected, label } of cases) {
    test(`${timezone}: ${name}の終了日と見通しの曜日が一致する`, () => {
      const previous = process.env.TZ;
      try {
        process.env.TZ = timezone;
        const [year, month, day, hours, minutes, seconds, milliseconds] = parts;
        const input = new Date(year, month, day, hours, minutes, seconds, milliseconds);
        const timestamp = input.getTime();
        const actual = getDisplayEndDate(input);
        assert.deepEqual([actual.getFullYear(), actual.getMonth(), actual.getDate()], expected);
        assert.equal(formatPlanDate(input), label);
        assert.equal(input.getTime(), timestamp);
        assert.notEqual(actual, input);
      } finally {
        if (previous === undefined) delete process.env.TZ;
        else process.env.TZ = previous;
      }
    });
  }
}

test("Ganttの文字列入力もDateと同じ終了日になる", () => {
  const input = new Date(2026, 11, 4);
  assert.equal(getDisplayEndDate(input.toISOString()).getTime(), getDisplayEndDate(input).getTime());
});

test("不正なDateは不正なまま返し、各画面の既存の空欄処理を維持する", () => {
  assert.ok(Number.isNaN(getDisplayEndDate(new Date(NaN)).getTime()));
});

test("不正な文字列も不正なDateとして返す", () => {
  assert.ok(Number.isNaN(getDisplayEndDate("invalid").getTime()));
});

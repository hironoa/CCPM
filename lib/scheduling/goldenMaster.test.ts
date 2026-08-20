/**
 * スケジュール計算のゴールデンマスター。
 *
 * C-2 でスケジュール計算を `lib/scheduling/` へ切り出す際に、振る舞いが変わっていないことを
 * 検出するための安全網。**移設作業中にこのテストの期待値を書き換えてはならない。**
 * 通らなくなったら、それは移設で結果が変わったということなので、実装側を直す。
 *
 * 期待値は `lib/scheduling/__fixtures__/goldenMaster.json` にある。取り直しは
 * `npm run golden:capture`。意図的に振る舞いを変えたとき以外は実行しないこと。
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

import {
  scenarios,
  runScenario,
  snapshotKey,
  timeZones,
  type TaskSnapshot,
} from "./goldenMasterScenarios.ts";

const fixturePath = join(
  import.meta.dirname,
  "__fixtures__",
  "goldenMaster.json",
);

const expected: Record<string, TaskSnapshot[]> = JSON.parse(
  readFileSync(fixturePath, "utf8"),
);

const originalTimeZone = process.env.TZ;

for (const timeZone of timeZones) {
  for (const scenario of scenarios) {
    const key = snapshotKey(scenario, timeZone);

    test(`ゴールデンマスター: ${key}`, () => {
      try {
        const actual = runScenario(scenario, timeZone);

        assert.ok(
          expected[key],
          `${key} の期待値がフィクスチャにありません。シナリオを追加したなら npm run golden:capture を実行してください`,
        );
        assert.deepEqual(actual, expected[key]);
      } finally {
        // 他のテストへタイムゾーンの変更を漏らさない
        if (originalTimeZone === undefined) delete process.env.TZ;
        else process.env.TZ = originalTimeZone;
      }
    });
  }
}

test("フィクスチャに余分な項目が残っていない", () => {
  const knownKeys = new Set(
    timeZones.flatMap((timeZone) =>
      scenarios.map((scenario) => snapshotKey(scenario, timeZone)),
    ),
  );
  const staleKeys = Object.keys(expected).filter((key) => !knownKeys.has(key));

  assert.deepEqual(
    staleKeys,
    [],
    "削除したシナリオの期待値が残っています。npm run golden:capture で取り直してください",
  );
});

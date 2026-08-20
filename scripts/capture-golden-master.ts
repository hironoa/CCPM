/**
 * ゴールデンマスターのスナップショットを取り直す。
 *
 *     npm run golden:capture
 *
 * 出力先は lib/scheduling/__fixtures__/goldenMaster.json。
 *
 * **意図的に振る舞いを変えたとき以外は実行しないこと。** このスクリプトは現在の実装の
 * 出力をそのまま正解として固定するため、バグを入れた直後に走らせるとバグごと固定される。
 * 移設作業（C-2）の最中は決して実行しない。
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { captureAll } from "../lib/scheduling/goldenMasterScenarios.ts";

const outputPath = join(
  import.meta.dirname,
  "..",
  "lib",
  "scheduling",
  "__fixtures__",
  "goldenMaster.json",
);

const captured = captureAll();

mkdirSync(dirname(outputPath), { recursive: true });
writeFileSync(outputPath, `${JSON.stringify(captured, null, 2)}\n`, "utf8");

const scenarioCount = Object.keys(captured).length;
const taskCount = Object.values(captured).reduce(
  (sum, tasks) => sum + tasks.length,
  0,
);
console.log(
  `ゴールデンマスターを更新しました: ${scenarioCount}シナリオ / ${taskCount}タスク`,
);
console.log(outputPath);

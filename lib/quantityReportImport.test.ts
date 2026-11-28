import assert from "node:assert/strict";
import test from "node:test";
import { buildDailyReport, type DailyReportInput } from "./dailyReport.ts";
import { parseTaskImportTsv } from "./taskImport.ts";
import { buildWbsPasteCells } from "./wbsClipboard.ts";
import { taskFieldsForEditor } from "./collaboration/editing-guard.ts";

const input = (): DailyReportInput => ({ date: "2026-11-30", resourceId: "r", resourceName: "担当",
  tasks: [{ id: "a", name: "QAC 指摘の確認", duration: 10, progress: 40, status: "in_progress", type: "regular", resourceId: "r", predecessors: [], quantityTotal: 60, quantityDone: 24 }],
  dailyLogs: [{ id: "l", taskId: "a", resourceId: "r", date: "2026-11-30", hours: 4 }],
  taskStatusLogs: [{ id: "s1", taskId: "a", date: "2026-11-29", progress: 20, remainingDuration: 8, quantityDone: 12 },
    { id: "s2", taskId: "a", date: "2026-11-30", progress: 40, remainingDuration: 6, quantityDone: 24 }], dailyScrumRecords: {} });
for (const unit of [undefined, "", "項目"]) test(`件数日報の当日増分とあしたの残量: ${unit}`, () => {
  const data = input(); data.tasks[0].quantityUnit = unit;
  const report = buildDailyReport(data);
  assert.ok(report.includes(`・QAC 指摘の確認：24 / 60 ${unit || "件"}（きょう 12 ${unit || "件"}）、4.0 時間`));
  assert.ok(report.includes(`・QAC 指摘の確認（残り 36 ${unit || "件"}）`));
  assert.match(report, /11\/30（月）/);
});
test("完了日報は件数と完了を表示し、件数なしは従来の時間表記", () => {
  const data = input(); data.tasks[0].status = "done"; data.tasks[0].quantityDone = 60;
  Object.assign(data.taskStatusLogs[1], { quantityDone: 60, progress: 100, remainingDuration: 0 });
  assert.match(buildDailyReport(data), /60 \/ 60 件、完了/);
  delete data.tasks[0].quantityTotal;
  assert.match(buildDailyReport(data), /4.0 時間、完了/);
});
test("過去の日報は後日の累計ではなく当日までの記録を使う", () => {
  const data = input(); data.date = "2026-11-29";
  data.dailyLogs[0].date = data.date;
  assert.match(buildDailyReport(data), /12 \/ 60 件（きょう 12 件）/);
});
for (const header of ["量", "件数", "数量", "規模"]) test(`取り込み見出し: ${header}`, () => {
  const parsed = parseTaskImportTsv(`タスク名\t${header}\t見積\nQAC\t６０ テスト項目\t8`);
  assert.equal(parsed.rows[0].quantityTotal, 60);
  assert.equal(parsed.rows[0].quantityUnit, "テスト項目");
});
test("見出しなしでは8列目も量と推測せず、明示した列だけ読む", () => {
  const text = "1\tQAC\t8\t0\t\t\t担当\t60件";
  assert.equal(parseTaskImportTsv(text).columns.quantity, undefined);
  assert.equal(parseTaskImportTsv(text).rows[0].quantityTotal, undefined);
  assert.equal(parseTaskImportTsv(text, 8, { columns: { quantity: 7 } }).rows[0].quantityTotal, 60);
  const legacy = parseTaskImportTsv("1\tQAC\t8\t2\t\t\t担当");
  assert.equal(legacy.rows[0].duration, 8);
  assert.equal(legacy.rows[0].actualDuration, 2);
  assert.equal(legacy.rows[0].resourceName, "担当");
  assert.equal(Object.hasOwn(legacy.rows[0], "quantityTotal"), false);
});
test("量の貼り付けは空行の元位置を保ち、編集中の3項目を守る", () => {
  assert.deepEqual(buildWbsPasteCells("60件\n\n120項目", 0, 2).cells, [
    { row: 0, col: 2, value: "60件" }, { row: 2, col: 2, value: "120項目" },
  ]);
  assert.deepEqual(taskFieldsForEditor("wbs", "quantity"), ["quantityTotal", "quantityUnit", "quantityDone"]);
});

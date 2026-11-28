import assert from "node:assert/strict";
import test from "node:test";
import { TASK_TSV_HEADER } from "./taskTsv.ts";
import { parseTaskImportTsv } from "./taskImport.ts";

const tsv = (...rows: string[][]): string =>
  rows.map((row) => row.join("\t")).join("\n");

const parents = (text: string) =>
  Object.fromEntries(
    parseTaskImportTsv(text).rows.map((row) => [row.no, row.parentNo]),
  );

test("Noがドット区切りなら親Noが空でも階層になる", () => {
  const result = parseTaskImportTsv(
    tsv(
      [...TASK_TSV_HEADER],
      ["1", "設計"],
      ["1.1", "基本設計"],
      ["1.1.1", "画面設計"],
      ["1.2", "詳細設計"],
      ["2", "実装"],
    ),
  );

  assert.deepEqual(
    result.rows.map((row) => [row.no, row.parentNo, row.parentInferred]),
    [
      ["1", undefined, false],
      ["1.1", "1", true],
      ["1.1.1", "1.1", true],
      ["1.2", "1", true],
      ["2", undefined, false],
    ],
  );
});

test("中間の階層が無ければ存在する祖先まで遡り、祖先が無ければ最上位にする", () => {
  assert.deepEqual(
    parents(tsv(["1", "a"], ["1.1.1", "b"], ["3.1", "c"], ["A-1", "d"])),
    { "1": undefined, "1.1.1": "1", "3.1": undefined, "A-1": undefined },
  );
});

test("親No列の指定はNoの階層より優先する", () => {
  assert.deepEqual(
    parents(
      tsv(["1", "a", "", "", ""], ["2", "b", "", "", ""], ["1.1", "c", "", "", "2"]),
    ),
    { "1": undefined, "2": undefined, "1.1": "2" },
  );
});

test("全角や末尾ドットのNoも同じNoとして突き合わせる", () => {
  assert.deepEqual(parents(tsv(["1.", "a"], ["１．１", "b"])), {
    "1": undefined,
    "1.1": "1",
  });
});

test("見出しの名前で列を対応づけ、並び順やWBSの列名の違いを吸収する", () => {
  const result = parseTaskImportTsv(
    tsv(
      ["担当", "タスク名", "開始日", "見積(h)", "No", "先行タスク"],
      ["Alice", "設計", "2026/1/5", "16", "1", ""],
      ["Bob", "実装", "2026/1/7", "24", "2", "1， 1.1"],
    ),
  );

  assert.equal(result.mappedByHeader, true);
  assert.deepEqual(result.columns, {
    no: 4,
    name: 1,
    duration: 3,
    actualDuration: undefined,
    parentNo: undefined,
    predecessorNos: 5,
    resourceName: 0,
  });
  assert.deepEqual(result.rows[1], {
    no: "2",
    name: "実装",
    duration: 24,
    actualDuration: 0,
    parentNo: undefined,
    parentInferred: false,
    predecessorNos: ["1", "1.1"],
    predecessorLabels: ["1", "1.1"],
    resourceName: "Bob",
  });
});

test("見出しが無ければ既定の並び順で読み取る", () => {
  const result = parseTaskImportTsv(
    tsv(["1", "設計", "16", "8", "", "", "Alice"], ["2", "実装", "", "", "1", "1", ""]),
  );

  assert.equal(result.hasHeader, false);
  assert.equal(result.mappedByHeader, false);
  assert.deepEqual(result.rows, [
    {
      no: "1",
      name: "設計",
      duration: 16,
      actualDuration: 8,
      parentNo: undefined,
      parentInferred: false,
      predecessorNos: [],
      predecessorLabels: [],
      resourceName: "Alice",
    },
    {
      no: "2",
      name: "実装",
      duration: 8,
      actualDuration: 0,
      parentNo: "1",
      parentInferred: false,
      predecessorNos: ["1"],
      predecessorLabels: ["1"],
      resourceName: "",
    },
  ]);
});

test("親子関係が循環する入力は拒否する", () => {
  assert.throws(
    () => parseTaskImportTsv(tsv(["1", "a", "", "", "1.1"], ["1.1", "b"])),
    /親子関係が循環しています/,
  );
});

test("タスク名が項目の別名と同じでもデータ行を見出しにしない", () => {
  for (const name of ["見積", "実績", "タスク", "担当"]) {
    const result = parseTaskImportTsv(
      tsv(["1", name, "16", "0", "", "", "Alice"], ["1.1", "担当", "8"]),
    );

    assert.equal(result.hasHeader, false, name);
    assert.deepEqual(
      result.rows.map((row) => [row.no, row.name, row.duration]),
      [
        ["1", name, 16],
        ["1.1", "担当", 8],
      ],
      name,
    );
  }
});

test("先行指定は正規化したNoと入力そのままの文字列の両方を保持する", () => {
  const [row] = parseTaskImportTsv(
    tsv(["2", "実装", "8", "0", "", "Ａ工程， 1.", ""]),
  ).rows;

  assert.deepEqual(row.predecessorNos, ["A工程", "1"]);
  assert.deepEqual(row.predecessorLabels, ["Ａ工程", "1."]);
});

for (const hoursPerDay of [6, 8]) {
  test(`予定工数の単位を${hoursPerDay}時間/日で換算する`, () => {
    const text = tsv(["No", "タスク名", "予定工数"], ["1", "設計", "2d"], ["2", "実装", "0.5人日"]);
    assert.deepEqual(parseTaskImportTsv(text, hoursPerDay).rows.map((row) => row.duration), [2 * hoursPerDay, 0.5 * hoursPerDay]);
  });
}
test("日当たり時間を省略すると8時間/日、読み取れない工数は8時間", () => {
  const text = tsv(["1", "設計", "2d"], ["2", "実装", "0.5人日"], ["3", "確認", "不明"], ["4", "試験", "8"]);
  assert.deepEqual(parseTaskImportTsv(text).rows.map((row) => row.duration), [16, 4, 8, 8]);
});

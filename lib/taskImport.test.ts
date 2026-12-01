import assert from "node:assert/strict";
import test from "node:test";
import { TASK_TSV_HEADER } from "./taskTsv.ts";
import { parseImportDate, parseTaskImportTsv } from "./taskImport.ts";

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
    quantity: undefined,
    startDate: 2,
    endDate: undefined,
    remainingDuration: undefined,
    actualStartDate: undefined,
    actualEndDate: undefined,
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
    startDate: "2026-01-07",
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
  const text = tsv(["No", "タスク名", "予定"], ["1", "設計", "2d"], ["2", "実装", "0.5人日"], ["3", "確認", "不明"], ["4", "試験", "8"]);
  assert.deepEqual(parseTaskImportTsv(text).rows.map((row) => row.duration), [16, 4, 8, 8]);
});


test("1列の箇条書きは空行を飛ばして全行をタスク名にする", () => {
  const result = parseTaskImportTsv("現象の再現\n\n  原因の調査\n　\n対策の検討");
  assert.deepEqual(result.rows.map((row) => row.name), ["現象の再現", "原因の調査", "対策の検討"]);
  assert.equal(result.columns.name, 0);
  assert.equal(result.columns.no, undefined);
  assert.equal(result.inferred, true);
});

test("作業名・時間・担当の順を内容から推測する", () => {
  const result = parseTaskImportTsv(tsv(["現象の再現", "1日", "佐藤"], ["原因を調査する", "2h", "佐藤"]), 6);
  assert.deepEqual(result.rows.map((row) => [row.name, row.duration, row.resourceName]),
    [["現象の再現", 6, "佐藤"], ["原因を調査する", 2, "佐藤"]]);
  assert.equal(result.columns.actualDuration, undefined);
  assert.equal(result.columns.parentNo, undefined);
  assert.equal(result.columns.predecessorNos, undefined);
});

test("No・作業名・時間・担当・メモを推測し、メモを使わない", () => {
  const result = parseTaskImportTsv(tsv(["１", "現象の再現", "8", "佐藤", "参考"], ["２", "原因を調査する", "16", "佐藤", "備考"]));
  assert.deepEqual(result.rows.map((row) => [row.no, row.name, row.duration, row.resourceName]),
    [["1", "現象の再現", 8, "佐藤"], ["2", "原因を調査する", 16, "佐藤"]]);
  assert.deepEqual(Object.values(result.columns).filter((index) => index !== undefined).sort(), [0, 1, 2, 3]);
});

test("既存担当名との一致は繰り返しや文字列長に優先する", () => {
  const result = parseTaskImportTsv(tsv(["現象の再現", "1日", "とても長い既存担当者の名前"]), 8, { knownResourceNames: ["とても長い既存担当者の名前"] });
  assert.equal(result.columns.resourceName, 2);
  assert.equal(result.rows[0].name, "現象の再現");
});

test("列指定を優先し、nullで項目を使わず、未指定の項目は自動判定する", () => {
  const result = parseTaskImportTsv(tsv(["No", "タスク名", "予定", "担当"], ["1", "作業", "4", "佐藤"]), 8,
    { columns: { name: 3, resourceName: null, no: null } });
  assert.equal(result.rows[0].name, "佐藤");
  assert.equal(result.rows[0].no, "row-0");
  assert.equal(result.rows[0].resourceName, "");
  assert.equal(result.rows[0].duration, 4);
});

test("見出しの有無を外から指定できる", () => {
  const text = tsv(["作業の一覧", "所要時間"], ["現象の再現", "1日"]);
  assert.equal(parseTaskImportTsv(text, 8, { hasHeader: true }).rows.length, 1);
  assert.equal(parseTaskImportTsv("タスク名\n実装", 8, { hasHeader: false }).rows.length, 2);
});

for (const [label, text] of [
  ["半角2文字", "親\n  子1\n    孫\n  子2\n別の親"],
  ["全角1文字", "親\n　子1\n　　孫\n　子2\n別の親"],
  ["混在", "親\n　子1\n　  孫\n　子2\n別の親"],
]) {
  test(`字下げ（${label}）の幅の順序から階層を作る`, () => {
    const rows = parseTaskImportTsv(text).rows;
    assert.deepEqual(rows.map((row) => row.parentNo), [undefined, "row-0", "row-1", "row-0", undefined]);
    assert.deepEqual(rows.map((row) => row.parentInferred), [false, true, true, true, false]);
    assert.deepEqual(rows.map((row) => row.name), ["親", "子1", "孫", "子2", "別の親"]);
  });
}

test("No列が全行空なら字下げを使い、明示した親Noは優先する", () => {
  const result = parseTaskImportTsv(tsv(["No", "タスク名", "親No"], ["", "親", ""], ["", "  子", ""], ["", "    孫", "row-0"]));
  assert.deepEqual(result.rows.map((row) => [row.parentNo, row.parentInferred]), [[undefined, false], ["row-0", true], ["row-0", false]]);
});

test("読めない時間の原文と未入力を区別し、両方8時間にする", () => {
  const { rows, durationIssues } = parseTaskImportTsv(tsv(["タスク名", "予定"], ["調査", "?"], ["対策", ""], ["確認", "2h"]));
  assert.equal(rows[0].duration, 8);
  assert.equal(rows[1].duration, 8);
  assert.equal(rows[2].duration, 2);
  assert.deepEqual(durationIssues, [
    { rowIndex: 0, kind: "unreadable", raw: "?" },
    { rowIndex: 1, kind: "missing", raw: "" },
  ]);
});

test("従来の7列は重複Noや文字列の先行指定でも列順を保持する", () => {
  const result = parseTaskImportTsv(tsv(["A", "設計", "8", "2", "", "既存の名前", "佐藤"], ["A", "実装", "4", "0", "", "A", "佐藤"]));
  assert.equal(result.inferred, false);
  assert.deepEqual(result.rows.map((row) => row.no), ["A", "A"]);
  assert.deepEqual(result.rows[0].predecessorLabels, ["既存の名前"]);
  assert.equal(result.rows[0].actualDuration, 2);
});

// origin/main の rows と突き合わせた従来形式。期待値は旧実装に依存させない。
for (const width of [2, 3, 4, 5, 6, 7]) {
  for (const withHeader of [false, true]) {
    test(`従来の${width}列・見出し${withHeader ? "あり" : "なし"}は空セルと先行指定を保持する`, () => {
      for (const predecessor of ["1", "1, 3", "既存工程", "existing-task-id", "１"]) {
        for (const trimTrailing of [false, true]) {
          const data = [
            ["1", "設計", "16", "8", "", "既存工程", "佐藤"],
            ["2", "実装", "1日", "", "1", predecessor, "鈴木"],
            ["3", "確認", "", "0", "", "", ""],
          ].map((row) => {
            const cells = row.slice(0, width);
            if (trimTrailing) while (cells.at(-1) === "") cells.pop();
            return cells;
          });
          const header = ["番号", "作業名", "見積", "実績", "親番号", "先行タスク", "担当"];
          const result = parseTaskImportTsv(tsv(...(withHeader ? [header.slice(0, width), ...data] : data)));
          const labels = predecessor.split(",").map((label) => label.trim());
          assert.equal(result.inferred, false);
          assert.equal(result.mappedByHeader, withHeader);
          assert.deepEqual(result.rows, [
            {
              no: "1", name: "設計", duration: width >= 3 ? 16 : 8,
              actualDuration: width >= 4 ? 8 : 0, parentNo: undefined, parentInferred: false,
              predecessorNos: width >= 6 ? ["既存工程"] : [],
              predecessorLabels: width >= 6 ? ["既存工程"] : [],
              resourceName: width >= 7 ? "佐藤" : "",
            },
            {
              no: "2", name: "実装", duration: 8, actualDuration: 0,
              parentNo: width >= 5 ? "1" : undefined, parentInferred: false,
              predecessorNos: width >= 6 ? (predecessor === "１" ? ["1"] : labels) : [],
              predecessorLabels: width >= 6 ? labels : [],
              resourceName: width >= 7 ? "鈴木" : "",
            },
            {
              no: "3", name: "確認", duration: 8, actualDuration: 0,
              parentNo: undefined, parentInferred: false,
              predecessorNos: [], predecessorLabels: [], resourceName: "",
            },
          ], `先行=${predecessor}, 末尾空セル省略=${trimTrailing}`);
        }
      }
    });
  }
}

test("担当者列を省いた従来形式で既存タスク名の先行指定と実績を失わない", () => {
  const result = parseTaskImportTsv("1\t設計\t16\t8\t\t既存工程\n2\t実装\t24\t0\t\t1");
  assert.equal(result.inferred, false);
  assert.deepEqual(result.rows, [
    {
      no: "1", name: "設計", duration: 16, actualDuration: 8,
      parentNo: undefined, parentInferred: false,
      predecessorNos: ["既存工程"], predecessorLabels: ["既存工程"], resourceName: "",
    },
    {
      no: "2", name: "実装", duration: 24, actualDuration: 0,
      parentNo: undefined, parentInferred: false,
      predecessorNos: ["1"], predecessorLabels: ["1"], resourceName: "",
    },
  ]);
});

test("予定の数値0も従来形式と判定し、既定の8時間で補う", () => {
  const result = parseTaskImportTsv("1\t設計\t0\t2\t\t既存工程");
  assert.equal(result.inferred, false);
  assert.deepEqual(result.rows.map((row) => [row.name, row.duration, row.actualDuration, row.predecessorLabels]),
    [["設計", 8, 2, ["既存工程"]]]);
});

for (const [label, cells] of [
  ["予定が時間でも数値でもない", ["1", "設計", "参考"]],
  ["実績が数値でない", ["1", "設計", "8", "8h"]],
  ["親NoがNoでない", ["1", "設計", "8", "0", "担当者"]],
  ["親Noが複数指定", ["1", "設計", "8", "0", "2,3"]],
] as const) {
  test(`${label}短い行は従来形式と判定せず推測する`, () => {
    assert.equal(parseTaskImportTsv(tsv([...cells])).inferred, true);
  });
}

test("見出しから開始日・終了日・残工数を読み取る", () => {
  const result = parseTaskImportTsv(tsv(
    ["タスク名", "見積(h)", "実績(h)", "残(h)", "開始日", "終了日"],
    ["設計", "16", "4", "10", "2026/12/1", "2026年12月3日"],
    ["実装", "2d", "", "0", "２０２６－１２－０４ 0:00", "2026.12.07"],
    ["試験", "8", "", "", "", ""],
  ));

  assert.equal(result.mappedByHeader, true);
  assert.deepEqual(
    result.rows.map((row) => [row.startDate, row.endDate, row.remainingDuration]),
    [["2026-12-01", "2026-12-03", 10], ["2026-12-04", "2026-12-07", 0], [undefined, undefined, undefined]],
  );
  assert.deepEqual(result.valueIssues, []);
});

test("読み取れない日付と残工数は取り込まず、該当セルを知らせる", () => {
  const result = parseTaskImportTsv(tsv(
    ["タスク名", "開始日", "終了日", "残工数"],
    ["設計", "2026/2/30", "来週", "たくさん"],
  ));

  assert.deepEqual(
    [result.rows[0].startDate, result.rows[0].endDate, result.rows[0].remainingDuration],
    [undefined, undefined, undefined],
  );
  assert.deepEqual(result.valueIssues, [
    { rowIndex: 0, field: "startDate", raw: "2026/2/30" },
    { rowIndex: 0, field: "endDate", raw: "来週" },
    { rowIndex: 0, field: "remainingDuration", raw: "たくさん" },
  ]);
});

test("年の無い日付は基準日に最も近い年で読み、基準日が無ければ読まない", () => {
  const base = new Date(2026, 10, 30);
  assert.equal(parseImportDate("12/1", base), "2026-12-01");
  assert.equal(parseImportDate("1月15日(金)", base), "2027-01-15");
  assert.equal(parseImportDate("10/1", base), "2026-10-01");
  assert.equal(parseImportDate("12/1"), null);
  assert.equal(parseImportDate("13/1", base), null);
});

test("見出しが無くても日付の列を開始日・終了日とし、タスク名やNoと取り違えない", () => {
  const result = parseTaskImportTsv(tsv(
    ["設計", "2026.12.01", "2026.12.03"],
    ["実装", "2026.12.04", "2026.12.08"],
  ));

  assert.equal(result.inferred, true);
  assert.equal(result.columns.name, 0);
  assert.equal(result.columns.no, undefined);
  assert.deepEqual(
    result.rows.map((row) => [row.name, row.startDate, row.endDate]),
    [["設計", "2026-12-01", "2026-12-03"], ["実装", "2026-12-04", "2026-12-08"]],
  );
});

test("実績日付の全別名は予定日・実績工数と衝突しない", () => {
  const starts = ["実績開始日", "実績開始", "実績着手日", "実績着手", "actualstart", "actualstartdate"];
  const ends = ["実績終了日", "実績終了", "実績完了日", "実績完了", "actualend", "actualenddate", "actualfinish", "actualfinishdate"];
  for (const start of starts) for (const end of ends) {
    const result = parseTaskImportTsv(tsv(
      ["タスク名", "着手日", "完了日", "実績工数", start, end],
      ["設計", "2026/11/1", "2026/11/30", "4", "11/2", "11/27"],
    ), 8, { baseDate: new Date(2026, 10, 1) });
    const row = result.rows[0];
    assert.deepEqual([row.startDate, row.endDate, row.actualDuration, row.actualStartDate, row.actualEndDate],
      ["2026-11-01", "2026-11-30", 4, "2026-11-02", "2026-11-27"]);
    assert.deepEqual(result.valueIssues, []);
  }
  assert.equal(parseTaskImportTsv(tsv(["タスク名", "実績", "実績開始日"], ["設計", "2", "2026/11/1"])).rows[0].actualDuration, 2);
});
test("実績開始が終了を超える場合は両セル、無効な日付はそのセルを注意にする", () => {
  const result = parseTaskImportTsv(tsv(
    ["タスク名", "実績開始日", "実績終了日"],
    ["逆順", "2026/12/2", "2026/12/1"],
    ["不正", "2026/2/30", "2026/12/1"],
  ));
  assert.equal(result.rows[0].actualStartDate, undefined);
  assert.equal(result.rows[0].actualEndDate, undefined);
  assert.equal(result.rows[1].actualEndDate, "2026-12-01");
  assert.deepEqual(result.valueIssues, [
    { rowIndex: 0, field: "actualStartDate", raw: "2026/12/2" },
    { rowIndex: 0, field: "actualEndDate", raw: "2026/12/1" },
    { rowIndex: 1, field: "actualStartDate", raw: "2026/2/30" },
  ]);
});
test("従来7列と内容推測では実績日付を推測せず、手動割当でのみ読める", () => {
  const legacy = parseTaskImportTsv("1\t作業\t8\t4\t\t\t佐藤");
  assert.equal(legacy.inferred, false);
  assert.equal(legacy.rows[0].actualDuration, 4);
  assert.equal(legacy.columns.actualStartDate, undefined);
  const text = "長い作業の名前\t8h\t2026/11/2\t2026/11/3\t2026/11/4";
  const inferred = parseTaskImportTsv(text);
  assert.equal(inferred.inferred, true);
  assert.equal(inferred.rows[0].startDate, "2026-11-02");
  assert.equal(inferred.rows[0].endDate, "2026-11-03");
  assert.equal(inferred.columns.actualStartDate, undefined);
  assert.equal(inferred.columns.actualEndDate, undefined);
  const assigned = parseTaskImportTsv(text, 8, { columns: { actualStartDate: 4 } });
  assert.equal(assigned.rows[0].actualStartDate, "2026-11-04");
});

import assert from "node:assert/strict";
import test from "node:test";
import type { Task } from "./types.ts";
import { buildDailyReport, commentsForDate, type DailyReportInput } from "./dailyReport.ts";
import { parseLocalDate, toLocalDateStr } from "./todayTasks.ts";

const task = (id: string, updates: Partial<Task> = {}): Task => ({
  id, name: id, duration: 16, progress: 0, status: "todo", type: "regular", resourceId: "r", predecessors: [], ...updates,
});
const input = (updates: Partial<DailyReportInput> = {}): DailyReportInput => ({
  date: "2026-11-30", resourceId: "r", resourceName: "高橋", tasks: [], dailyLogs: [], taskStatusLogs: [], dailyScrumRecords: {}, ...updates,
});

test("Teamsに貼る日報の全文が指定の形になる", () => {
  const report = buildDailyReport(input({ tasks: [
    task("q", { name: "QAC 指摘の確認", status: "in_progress", remainingDuration: 12,
      comments: [{ id: "c", text: "誤検知が多い。抑止ルールを相談したい", createdAt: new Date(2026, 10, 30, 18).toISOString() }] }),
    task("done", { name: "再現手順の確立", status: "done" }), task("next", { name: "対策案の検討" }),
    task("hold", { name: "割り込み処理の確認", status: "on_hold", onHoldReason: "回路担当の回答待ち" }),
  ], dailyLogs: [{ id: "l1", taskId: "q", resourceId: "r", date: "2026-11-30", hours: 4 },
    { id: "l2", taskId: "done", resourceId: "r", date: "2026-11-30", hours: 2 }],
  taskStatusLogs: [{ id: "s1", taskId: "q", date: "2026-11-30", progress: 25, remainingDuration: 12 },
    { id: "s2", taskId: "done", date: "2026-11-30", progress: 100, remainingDuration: 0 }],
  }));
  assert.equal(report, `【日報】11/30（月）高橋
■ きょうの作業
・QAC 指摘の確認：4.0 時間、残り 12 時間（進行中）
・再現手順の確立：2.0 時間、完了
■ あしたの予定
・QAC 指摘の確認（残り 12 時間）
・対策案の検討
■ 困りごと・コメント
・QAC 指摘の確認：誤検知が多い。抑止ルールを相談したい
・割り込み処理の確認（保留）：回路担当の回答待ち
■ 勤怠
・作業時間 6.0 時間`);
});
test("実績もコメントも無い日はなしと0.0時間", () => {
  assert.equal(buildDailyReport(input()), `【日報】11/30（月）高橋
■ きょうの作業
・なし
■ あしたの予定
・なし
■ 困りごと・コメント
・なし
■ 勤怠
・作業時間 0.0 時間`);
});
test("その日に完了・保留にした作業は実績ゼロでもきょうの作業に載る", () => {
  const report = buildDailyReport(input({ tasks: [task("完了", { status: "done" }), task("保留", { status: "on_hold", onHoldReason: "回答待ち" })],
    taskStatusLogs: [{ id: "s", taskId: "完了", date: "2026-11-30", progress: 100, remainingDuration: 0 },
      { id: "h", taskId: "保留", date: "2026-11-30", progress: 0, remainingDuration: 16 }],
    dailyScrumRecords: { "2026-11-30": { date: "2026-11-30", resourcePlans: { r: { plannedTaskIds: [], blockedTaskIds: ["保留"] } }, goals: {} } } }));
  assert.match(report, /・完了：0.0 時間、完了/);
  assert.match(report, /・保留：0.0 時間、残り 16 時間（保留）/);
  assert.match(report, /・保留（保留）：回答待ち/);
});
test("あしたは保留と完了を除き、進行中→開始日順の最大3件", () => {
  const report = buildDailyReport(input({ tasks: [task("遅い", { startDate: new Date(2026, 11, 2) }),
    task("早い", { startDate: new Date(2026, 10, 29) }), task("中間", { startDate: new Date(2026, 10, 30) }),
    task("進行中", { status: "in_progress", remainingDuration: 4 }), task("保留", { status: "on_hold" }), task("完了", { status: "done" })] }));
  assert.equal(report.split("■ あしたの予定\n")[1].split("\n■")[0], "・進行中（残り 4 時間）\n・早い\n・中間");
});
test("実績は当日・当人分だけを合計し、別の日や他人のコメントは含めない", () => {
  const report = buildDailyReport(input({ tasks: [task("自分", { comments: [
    { id: "today", text: "学んだ", createdAt: new Date(2026, 10, 30, 18).toISOString() },
    { id: "yesterday", text: "昨日のこと", createdAt: new Date(2026, 10, 29, 18).toISOString() },
  ] }), task("他人", { resourceId: "other", comments: [{ id: "other", text: "他人のこと", createdAt: new Date(2026, 10, 30, 18).toISOString() }] })],
  dailyLogs: [{ id: "a", taskId: "自分", resourceId: "r", date: "2026-11-30", hours: 1.5 },
    { id: "b", taskId: "自分", resourceId: "r", date: "2026-11-30", hours: 2 },
    { id: "c", taskId: "自分", resourceId: "other", date: "2026-11-30", hours: 8 },
    { id: "d", taskId: "自分", resourceId: "r", date: "2026-11-29", hours: 8 }] }));
  assert.match(report, /・自分：3.5 時間/);
  assert.match(report, /・自分：学んだ/);
  assert.match(report, /・作業時間 3.5 時間/);
  assert.doesNotMatch(report, /昨日のこと|他人のこと/);
});
for (const timezone of ["Asia/Tokyo", "America/Los_Angeles"]) {
  test(`${timezone}で深夜・夜の見出しの日付と曜日およびコメントがローカル日付になる`, () => {
    const previous = process.env.TZ;
    try {
      process.env.TZ = timezone;
      for (const hour of [0, 23]) {
        const local = new Date(2026, 10, 30, hour, 30);
        const date = toLocalDateStr(local);
        assert.equal(date, "2026-11-30");
        assert.equal(parseLocalDate(date).getDate(), 30);
        assert.equal(buildDailyReport(input({ date })).split("\n")[0], "【日報】11/30（月）高橋");
        const comments = commentsForDate([task("a", { comments: [{ id: "c", text: "日付", createdAt: local.toISOString() }] })], date);
        assert.equal(comments.length, 1);
      }
    } finally {
      if (previous === undefined) delete process.env.TZ;
      else process.env.TZ = previous;
    }
  });
}

test("前日から持ち越した保留は困りごとへ載せ、当日の作業とは数えない", () => {
  const report = buildDailyReport(input({ tasks: [task("回答待ち", { status: "on_hold" })],
    taskStatusLogs: [{ id: "h", taskId: "回答待ち", date: "2026-11-29", progress: 0, remainingDuration: 16 }],
    dailyScrumRecords: { "2026-11-30": { date: "2026-11-30", resourcePlans: { r: { plannedTaskIds: [], blockedTaskIds: ["回答待ち"] } }, goals: {} } } }));
  assert.match(report, /■ きょうの作業\n・なし/);
  assert.match(report, /・回答待ち（保留）：理由は未入力/);
});
test("担当が移った作業でも自分が当日記録した実績は日報に残す", () => {
  const report = buildDailyReport(input({ tasks: [task("引き継ぎ", { resourceId: "other" })],
    dailyLogs: [{ id: "l", taskId: "引き継ぎ", resourceId: "r", date: "2026-11-30", hours: 2 }] }));
  assert.match(report, /・引き継ぎ：2.0 時間/);
  assert.match(report, /・作業時間 2.0 時間/);
});

for (const withLimit of [false, true]) for (const withNonTask of [false, true]) test(`勤怠: 上限${withLimit}・作業以外${withNonTask}`, () => {
  const report = buildDailyReport(input({ tasks: [task("a")],
    dailyLogs: [{ id: "l", taskId: "a", resourceId: "r", date: "2026-11-30", hours: 4 }],
    nonTaskLogs: withNonTask ? [{ id: "n", resourceId: "r", date: "2026-11-30", hours: 3.5 }] : [],
    resources: [{ id: "r", name: "高橋", capacity: 8, ...(withLimit ? { monthlyHourLimit: 140 } : {}) }],
  }));
  const attendance = withNonTask ? "・稼働 7.5 時間（作業 4.0、作業以外 3.5）" : "・作業時間 4.0 時間";
  assert.equal(report.split("■ 勤怠\n")[1], attendance + (withLimit ? `（今月 ${withNonTask ? "7.5" : "4.0"} / 140 時間）` : ""));
});

const plannedInput = (planTaskIds: string[], updates: Partial<DailyReportInput> = {}): DailyReportInput => input({
  dailyScrumRecords: { "2026-11-30": {
    date: "2026-11-30", goals: {}, resourcePlans: { r: { plannedTaskIds: [], blockedTaskIds: [], planTaskIds } },
  } }, ...updates,
});

test("確定予定は自分の末端作業だけを3区分で数え、持ち越しの名前を出す", () => {
  const report = buildDailyReport(plannedInput(["done", "continued", "carry", "other", "parent", "buffer", "missing", "carry"], {
    tasks: [task("done"), task("continued"), task("carry", { name: "画面設計書のレビュー" }),
      task("other", { resourceId: "other" }), task("parent"), task("child", { parentId: "parent" }), task("buffer", { type: "feeding_buffer" })],
    dailyLogs: [{ id: "l", taskId: "continued", resourceId: "r", date: "2026-11-30", hours: 1 }],
    taskStatusLogs: [{ id: "s", taskId: "done", date: "2026-11-30", progress: 100, remainingDuration: 0 }],
  }));
  assert.match(report, /■ きょうの予定\n・3 件：終わった 1、続き 1、持ち越し 1\n・持ち越し：画面設計書のレビュー\n■ きょうの作業/);
});

test("完了ログがなくても当日の実績で見積もりを使い切った予定は終わったに数える", () => {
  const report = buildDailyReport(plannedInput(["a"], {
    tasks: [task("a", { status: "done", progress: 100, remainingDuration: 0 })],
    dailyLogs: [{ id: "l", taskId: "a", resourceId: "r", date: "2026-11-30", hours: 16 }],
  }));
  assert.match(report, /■ きょうの予定\n・1 件：終わった 1、続き 0、持ち越し 0\n■ きょうの作業\n・a：16.0 時間、完了/);
});

test("別の日に完了し当日に手をつけていない予定は持ち越しのままにする", () => {
  for (const completedDate of ["2026-11-29", "2026-12-01"]) {
    const report = buildDailyReport(plannedInput(["a"], {
      tasks: [task("a", { status: "done", progress: 100, remainingDuration: 0 })],
      dailyLogs: [{ id: "l", taskId: "a", resourceId: "r", date: completedDate, hours: 16 }],
      taskStatusLogs: [{ id: "s", taskId: "a", date: completedDate, progress: 100, remainingDuration: 0 }],
    }));
    assert.match(report, /■ きょうの予定\n・1 件：終わった 0、続き 0、持ち越し 1\n・持ち越し：a\n■ きょうの作業\n・なし/);
  }
});

test("状態ログだけでも続きになり、持ち越し0件では名前の行を出さない", () => {
  const report = buildDailyReport(plannedInput(["a"], {
    tasks: [task("a")], taskStatusLogs: [{ id: "s", taskId: "a", date: "2026-11-30", progress: 10, remainingDuration: 12 }],
  }));
  assert.match(report, /■ きょうの予定\n・1 件：終わった 0、続き 1、持ち越し 0\n■ きょうの作業/);
  assert.doesNotMatch(report, /・持ち越し：/);
});

test("確定した空の予定は予定なしの1行にする", () => {
  const report = buildDailyReport(plannedInput([], { tasks: [task("a")] }));
  assert.match(report, /■ きょうの予定\n・予定なし\n■ きょうの作業/);
});

test("予定外の時間・件数・完了の各作業行の末尾に印を付け、予定内には付けない", () => {
  const data = {
    tasks: [task("planned"), task("hours"), task("quantity", { quantityTotal: 10, quantityDone: 2 }),
      task("done", { status: "done", quantityTotal: 10, quantityDone: 10 })],
    dailyLogs: ["planned", "hours", "quantity", "done"].map(taskId => ({ id: taskId, taskId, resourceId: "r", date: "2026-11-30", hours: 1 })),
  };
  const report = buildDailyReport(plannedInput(["planned"], data));
  const work = report.split("■ きょうの作業\n")[1].split("\n■")[0].split("\n");
  assert.equal(work[0], "・planned：1.0 時間、残り 15 時間（未着手）");
  for (const line of work.slice(1)) assert.ok(line.endsWith("（予定になかった作業）"));
  assert.doesNotMatch(buildDailyReport(input(data)), /■ きょうの予定|予定になかった作業/);
});

test("日報のあしたの予定は進行中と先頭3件を残し、手をつけなかった予定も入る", () => {
  const report = buildDailyReport(plannedInput(["carry"], {
    tasks: [task("active", { status: "in_progress" }), task("a"), task("b"), task("carry")],
  }));
  assert.equal(report.split("■ あしたの予定\n")[1].split("\n■")[0], "・active（残り 16 時間）\n・a\n・b\n・carry");
});

test("作業なしの0時間記録は日報の勤怠を変えない", () => {
  const base = input({ tasks: [task("a")], dailyLogs: [{ id: "l", taskId: "a", resourceId: "r", date: "2026-11-30", hours: 4 }],
    resources: [{ id: "r", name: "高橋", capacity: 8, monthlyHourLimit: 140 }] });
  assert.equal(buildDailyReport({ ...base, nonTaskLogs: [{ id: "n", resourceId: "r", date: "2026-11-30", hours: 0, noWork: true }] }), buildDailyReport(base));
});

test("あしたの予定は次の営業日の目標を末尾に付け、目標の無い行は変えない", () => {
  const report = buildDailyReport(input({ date: "2026-11-27", tasks: [
    task("a", { name: "ログイン画面の実装", status: "in_progress", remainingDuration: 8 }), task("b"),
  ], dailyScrumRecords: {
    "2026-11-27": { date: "2026-11-27", resourcePlans: {}, goals: { "r-a": "きょうの分" } },
    "2026-11-30": { date: "2026-11-30", resourcePlans: {}, goals: { "r-a": " 単体テストまで ", "other-b": "別の担当" } },
  } }));
  assert.equal(report.split("■ あしたの予定\n")[1].split("\n■")[0], "・ログイン画面の実装（残り 8 時間）：単体テストまで\n・b");
});

test("きょうの目標は件数と持ち越しのあとにplannedの順で出し、予定外は出さない", () => {
  const data = plannedInput(["b", "a"], { tasks: [task("a"), task("b"), task("c")] });
  data.dailyScrumRecords[data.date].goals = { "r-b": "後半まで", "r-a": " 前半まで ", "r-c": "予定外", "other-a": "他人" };
  const report = buildDailyReport(data);
  assert.equal(report.split("■ きょうの予定\n")[1].split("\n■")[0],
    "・2 件：終わった 0、続き 0、持ち越し 2\n・持ち越し：a、b\n・aの目標：前半まで\n・bの目標：後半まで");
});

test("予定が未定義なら目標があってもきょうの予定の節を出さない", () => {
  const report = buildDailyReport(input({ tasks: [task("a")], dailyScrumRecords: {
    "2026-11-30": { date: "2026-11-30", resourcePlans: {}, goals: { "r-a": "テストまで" } },
  } }));
  assert.doesNotMatch(report, /■ きょうの予定|の目標：/);
});

test("目標が無いデータは既存の日報全文と同じ", () => {
  const report = buildDailyReport(plannedInput(["a"], { tasks: [task("a")] }));
  assert.equal(report, `【日報】11/30（月）高橋
■ きょうの予定
・1 件：終わった 0、続き 0、持ち越し 1
・持ち越し：a
■ きょうの作業
・なし
■ あしたの予定
・a
■ 困りごと・コメント
・なし
■ 勤怠
・作業時間 0.0 時間`);
});


test("日報コメントも同名作業を全階層で区別する", () => {
  const report = buildDailyReport(input({ tasks: [
    task("root", { name: "製品" }), task("screen", { name: "画面", parentId: "root" }),
    task("detail", { name: "詳細", parentId: "screen" }),
    task("review", { name: "レビュー", parentId: "detail", comments: [
      { id: "comment", text: "確認済み", createdAt: new Date(2026, 10, 30, 12).toISOString() },
    ] }),
  ] }));
  assert.match(report, /・製品 › 画面 › 詳細 › レビュー：確認済み/);
});

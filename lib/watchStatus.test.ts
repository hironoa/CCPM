import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildWatchStatus, estimatedRatioAhead, recentWorkingDates, formatWatchSignalSentence,
  formatWatchPlanSentence, formatWatchCountermeasureSentence, formatWatchRulesSentence,
} from "./watchStatus.ts";
import type { WatchSignal } from "./watchStatus.ts";
import type { Countermeasure, Task } from "./types.ts";

const date = "2026-12-01";
const task = (id: string, overrides: Partial<Task> = {}): Task => ({ id, name: id, type: "regular", predecessors: [],
  duration: 8, progress: 0, status: "in_progress", ...overrides });
const measure = (overrides: Partial<Countermeasure> = {}): Countermeasure => ({ id: "m", action: "範囲を相談する", owner: "リーダー", createdDate: date, ...overrides });
const red: WatchSignal[] = [{ date: "2026-11-30", zone: "danger" }, { date, zone: "danger" }];
const status = (input: Partial<Parameters<typeof buildWatchStatus>[0]> = {}) => buildWatchStatus({
  date, signals: [], tasks: [], resources: [], dailyLogs: [], taskStatusLogs: [], countermeasures: [], ...input,
});

test("稼働日の列は当日を含み、土日と祝日を飛ばして古い順になる", () => {
  assert.deepEqual(recentWorkingDates("2026-11-24", 3), ["2026-11-19", "2026-11-20", "2026-11-24"]);
  assert.deepEqual(recentWorkingDates("2026-11-23", 2), ["2026-11-19", "2026-11-20"]);
  assert.deepEqual(recentWorkingDates("2026-11-22", 1), ["2026-11-20"]);
  assert.deepEqual(recentWorkingDates(date, 0), []);
});

test("現在の色と継続日数は末尾から数え、信号はそのまま返す", () => {
  const signals: WatchSignal[] = [{ date: "2026-11-27", zone: "warning" }, ...red];
  const result = status({ signals });
  assert.equal(result.signals, signals);
  assert.equal(result.currentZone, "danger");
  assert.equal(result.streak, 2);
  assert.equal(status({ signals: [...red, { date: "2026-12-02", zone: "warning" }] }).streak, 1);
  assert.equal(status().currentZone, null);
  assert.equal(status().streak, 0);
});

test("赤1日では出番でなく、赤2日で対策のない遅れがあれば出番", () => {
  const tasks = [task("a", { actualDuration: 9 })];
  assert.equal(status({ signals: red.slice(1), tasks }).needsAttention, false);
  const result = status({ signals: red, tasks });
  assert.equal(result.unaddressedDelays, 1);
  assert.deepEqual(result.reasons, [{ type: "unaddressed-danger", text: "赤が2営業日続いていて、対策のない遅れが1件あります。" }]);
  assert.equal(result.needsAttention, true);
  assert.equal(status({ signals: red.map(item => ({ ...item, zone: "warning" })), tasks }).needsAttention, false);
});

test("赤2日でも全ての遅れに対策があれば出番でない。対策ゼロなら遅れゼロでも出番", () => {
  const tasks = [task("a", { actualDuration: 9 }), task("b", { actualDuration: 9 })];
  const countermeasures = [measure({ taskId: "a" }), measure({ id: "n", taskId: "b" })];
  assert.equal(status({ signals: red, tasks, countermeasures }).needsAttention, false);
  assert.equal(status({ signals: red, tasks, countermeasures: countermeasures.slice(0, 1) }).unaddressedDelays, 1);
  assert.equal(status({ signals: red }).reasons[0].text, "赤が2営業日続いていて、対策がまだ書かれていません。");
  assert.equal(status({ signals: red, countermeasures: [measure()] }).needsAttention, false);
});

test("相談は未完了だけを数え、済んだ対策も対策数から外す", () => {
  const open = measure({ escalated: true });
  const result = status({ countermeasures: [open, measure({ id: "done", escalated: true, doneDate: date }), measure({ id: "normal" })] });
  assert.deepEqual(result.escalations, [open]);
  assert.equal(result.openCountermeasures, 2);
  assert.deepEqual(result.reasons, [{ type: "escalation", text: "リーダーが上に相談したいことを1件書いています。" }]);
  assert.equal(status({ countermeasures: [measure({ escalated: true, doneDate: date })] }).needsAttention, false);
  assert.equal(status({ tasks: [task("a", { actualDuration: 9 })], countermeasures: [measure({ taskId: "a", doneDate: date })] }).unaddressedDelays, 1);
});

test("計画は進行中か14暦日以内の開始予定を数え、親・完了・バッファを除く", () => {
  const tasks = [
    task("before", { status: "todo", startDate: new Date(2026, 10, 30) }),
    task("edge", { status: "todo", startDate: new Date(2026, 11, 15), isUnestimated: true }),
    task("after", { status: "todo", startDate: new Date(2026, 11, 16), isUnestimated: true }),
    task("active", { startDate: new Date(2027, 0, 1) }),
    task("undated", { status: "todo", isUnestimated: true }),
    task("parent", { isUnestimated: true }), task("child", { parentId: "parent" }),
    task("done", { status: "done", isUnestimated: true }), task("buffer", { type: "project_buffer", isUnestimated: true }),
  ];
  assert.equal(estimatedRatioAhead(tasks, date, 14), 3 / 4);
  assert.equal(estimatedRatioAhead([], date, 14), null);
  assert.equal(estimatedRatioAhead([task("future", { status: "todo", startDate: new Date(2026, 11, 16) })], date, 14), null);
});

test("時間が決まった割合はちょうど50%なら出番でなく、下回ると出番。対象なしも出番でない", () => {
  const tasks = [task("estimated"), task("rough", { isUnestimated: true })];
  assert.equal(status({ tasks }).estimatedRatio, 0.5);
  assert.equal(status({ tasks }).needsAttention, false);
  assert.deepEqual(status({ tasks: [...tasks, task("rough2", { isUnestimated: true })] }).reasons,
    [{ type: "unestimated", text: "この先2週間の計画は、33%しか時間が決まっていません。" }]);
  assert.equal(status().estimatedRatio, null);
  assert.equal(status().needsAttention, false);
});

test("3つの理由は独立して同時に並ぶ", () => {
  const result = status({ signals: red, tasks: [task("a", { actualDuration: 9, isUnestimated: true })], countermeasures: [measure({ escalated: true })] });
  assert.deepEqual(result.reasons.map(reason => reason.type), ["unaddressed-danger", "escalation", "unestimated"]);
});

test("信号の文は実際の履歴日数と色の継続を示す", () => {
  assert.equal(formatWatchSignalSentence(red), "直近2営業日。いまは赤で、2日続いています。");
  assert.equal(formatWatchSignalSentence([{ date, zone: "warning" }]), "直近1営業日。いまは黄です。");
  assert.equal(formatWatchSignalSentence(red.map(item => ({ ...item, zone: "safe" }))), "直近2営業日。ずっと緑です。");
  assert.equal(formatWatchSignalSentence([]), "信号の履歴はまだありません。");
});

test("計画・対策・出番の説明を文にし、割合は四捨五入する", () => {
  assert.equal(formatWatchPlanSentence(0.6), "この先2週間の計画は、60%の時間が決まっています。");
  assert.equal(formatWatchPlanSentence(2 / 3), "この先2週間の計画は、67%の時間が決まっています。");
  assert.equal(formatWatchPlanSentence(null), "この先2週間に始まる作業はありません。");
  assert.equal(formatWatchCountermeasureSentence({ openCountermeasures: 1, unaddressedDelays: 0 }), "リーダーが対策を1件書いています。");
  assert.equal(formatWatchCountermeasureSentence({ openCountermeasures: 0, unaddressedDelays: 2 }), "対策はまだ書かれていません。対策のない遅れが2件あります。");
  assert.equal(formatWatchCountermeasureSentence({ openCountermeasures: 0, unaddressedDelays: 0 }), "対策が要る遅れはありません。");
  assert.equal(formatWatchRulesSentence(), "出番になるのは、赤が2営業日続いて対策がないとき、リーダーが「上に相談する」を選んだとき、この先2週間の計画で時間の決まった作業が50%を下回ったときです。");
});

import assert from "node:assert/strict";
import test from "node:test";
import { getEvmStartLoopDay, shouldZeroEvmActuals } from "./evmHistoryRange.ts";
import { toLocalDateStr } from "./todayTasks.ts";

for (const timezone of ["Asia/Tokyo", "America/Los_Angeles"]) {
  const check = (name: string, run: () => void) => test(`${timezone}: ${name}`, () => {
    const previous = process.env.TZ;
    try {
      process.env.TZ = timezone;
      run();
    } finally {
      if (previous === undefined) delete process.env.TZ;
      else process.env.TZ = previous;
    }
  });
  const scope = () => ({
    taskIds: new Set(["own"]),
    dailyLogs: [] as { taskId: string; date: string }[],
    taskStatusLogs: [] as { taskId: string; date: string }[],
  });
  const origin = () => new Date(2026, 11, 1);

  check("開始前に実績がなければ全員・担当者別とも開始前日は0で基準日程から表示する", () => {
    const selected = scope();
    selected.dailyLogs.push({ taskId: "own", date: "2026-12-01" });
    selected.taskStatusLogs.push({ taskId: "own", date: "2026-12-02" });
    for (const input of [selected, { ...selected, feverHistory: [{ date: "2026-12-01" }] }]) {
      assert.equal(shouldZeroEvmActuals(-1, "2026-11-30", input), true);
      assert.equal(getEvmStartLoopDay(origin(), 0, input), -1);
      assert.equal(getEvmStartLoopDay(origin(), -15, input), -16);
    }
  });

  check("全員表示は当日以前の履歴があれば開始前日も直近のEV・ACを使う", () => {
    for (const date of ["2026-11-17", "2026-11-30"]) {
      const input = { ...scope(), feverHistory: [{ date }] };
      assert.equal(shouldZeroEvmActuals(-1, "2026-11-30", input), false);
    }
  });

  check("全員表示は作業・状態ログがあっても履歴がなければ開始前日を0にする", () => {
    const input = {
      ...scope(),
      dailyLogs: [{ taskId: "own", date: "2026-11-17" }],
      taskStatusLogs: [{ taskId: "own", date: "2026-11-17" }],
      feverHistory: [],
    };
    assert.equal(shouldZeroEvmActuals(-1, "2026-11-30", input), true);
  });

  check("担当者別は対象の作業ログか状態ログが当日以前にあれば通常計算する", () => {
    for (const key of ["dailyLogs", "taskStatusLogs"] as const) {
      for (const date of ["2026-11-17", "2026-11-30"]) {
        const input = scope();
        input[key].push({ taskId: "own", date });
        assert.equal(shouldZeroEvmActuals(-1, "2026-11-30", input), false);
      }
    }
  });

  check("担当者別は他の対象タスクのログや未来の記録では開始前日の0を解除しない", () => {
    const input = {
      ...scope(),
      dailyLogs: [{ taskId: "other", date: "2026-11-01" }, { taskId: "own", date: "2026-12-01" }],
      taskStatusLogs: [{ taskId: "other", date: "2026-11-01" }, { taskId: "own", date: "2026-12-01" }],
    };
    assert.equal(shouldZeroEvmActuals(-1, "2026-11-30", input), true);
    assert.equal(getEvmStartLoopDay(origin(), 0, input), -1);
  });

  check("開始前日以外は記録がなくても既存の通常計算を維持する", () => {
    for (const input of [scope(), { ...scope(), feverHistory: [] }]) {
      assert.equal(shouldZeroEvmActuals(-2, "2026-11-29", input), false);
      assert.equal(shouldZeroEvmActuals(0, "2026-12-01", input), false);
    }
  });

  check("全員・担当者別とも最も早い対象作業ログの1日前まで範囲を広げる", () => {
    const selected = {
      ...scope(),
      dailyLogs: [
        { taskId: "own", date: "2026-11-29" },
        { taskId: "other", date: "2026-10-01" },
        { taskId: "own", date: "2026-11-17" },
      ],
    };
    for (const input of [selected, { ...selected, feverHistory: [] }]) {
      assert.equal(getEvmStartLoopDay(origin(), -5, input), -15);
      // 基準日程が11/16なら、作業ログが11/17でも従来の11/15から。
      assert.equal(getEvmStartLoopDay(origin(), -15, input), -16);
    }
  });

  check("全員表示だけ最も早い履歴の1日前まで広げ、状態ログだけでは範囲を広げない", () => {
    const selected = {
      ...scope(),
      dailyLogs: [{ taskId: "own", date: "2026-11-17" }],
      taskStatusLogs: [{ taskId: "own", date: "2026-10-01" }],
    };
    assert.equal(getEvmStartLoopDay(origin(), 0, selected), -15);
    assert.equal(getEvmStartLoopDay(origin(), 0, {
      ...selected, feverHistory: [{ date: "2026-11-29" }, { date: "2026-11-10" }],
    }), -22);
    assert.equal(getEvmStartLoopDay(origin(), 0, { ...selected, dailyLogs: [] }), -1);
  });

  check("夏時間の境界をまたいでも最初の実績の前日と判定日がローカル暦日で一致する", () => {
    for (const [start, date, expectedDay, expectedDate] of [
      [new Date(2026, 2, 10), "2026-03-07", -4, "2026-03-06"],
      [new Date(2026, 10, 3), "2026-10-31", -4, "2026-10-30"],
    ] as const) {
      const selected = { ...scope(), dailyLogs: [{ taskId: "own", date }] };
      const day = getEvmStartLoopDay(start, 0, selected);
      assert.equal(day, expectedDay);
      const firstDate = new Date(start);
      firstDate.setDate(firstDate.getDate() + day);
      assert.equal(toLocalDateStr(firstDate), expectedDate);
      const previousDate = new Date(start);
      previousDate.setDate(previousDate.getDate() - 1);
      for (const input of [selected, { ...selected, feverHistory: [{ date }] }]) {
        assert.equal(shouldZeroEvmActuals(-1, toLocalDateStr(previousDate), input), false);
      }
    }
  });
}

import assert from "node:assert/strict";
import test from "node:test";
import {
  clearNotifications,
  describeError,
  dismissNotification,
  getNotifications,
  notify,
  subscribeNotifications,
} from "./notifications.ts";

test.beforeEach(() => {
  clearNotifications();
});

test("通知を追加すると購読者へ通知される", () => {
  let calls = 0;
  const unsubscribe = subscribeNotifications(() => {
    calls += 1;
  });

  notify({ tone: "error", message: "保存に失敗しました" });

  assert.equal(calls, 1);
  assert.equal(getNotifications().length, 1);
  assert.equal(getNotifications()[0].message, "保存に失敗しました");
  unsubscribe();
});

test("errorは自動で閉じず、infoには既定の表示時間が入る", () => {
  notify({ tone: "error", message: "失敗" });
  notify({ tone: "info", message: "お知らせ" });

  const [failure, info] = getNotifications();
  assert.equal(failure.durationMs, null);
  assert.equal(typeof info.durationMs, "number");
});

test("表示上限を超えた通知は古いものから捨てられる", () => {
  for (let index = 0; index < 6; index += 1) {
    notify({ tone: "error", message: `通知${index}` });
  }

  const current = getNotifications();
  assert.equal(current.length, 4);
  assert.equal(current[0].message, "通知2");
  assert.equal(current[3].message, "通知5");
});

test("個別に閉じられ、存在しないIDでは購読者を呼ばない", () => {
  const id = notify({ tone: "error", message: "失敗" });
  let calls = 0;
  const unsubscribe = subscribeNotifications(() => {
    calls += 1;
  });

  dismissNotification(id);
  assert.equal(getNotifications().length, 0);
  assert.equal(calls, 1);

  dismissNotification(id);
  assert.equal(calls, 1);
  unsubscribe();
});

test("購読解除後は呼ばれない", () => {
  let calls = 0;
  const unsubscribe = subscribeNotifications(() => {
    calls += 1;
  });
  unsubscribe();

  notify({ tone: "info", message: "お知らせ" });
  assert.equal(calls, 0);
});

test("describeErrorはErrorのメッセージと非Errorの両方を扱う", () => {
  assert.equal(describeError(new Error("権限がありません")), "権限がありません");
  assert.equal(describeError("文字列のエラー"), "文字列のエラー");
  assert.equal(describeError({}), "原因を特定できませんでした。");
  assert.equal(describeError(new Error("")), "原因を特定できませんでした。");
});

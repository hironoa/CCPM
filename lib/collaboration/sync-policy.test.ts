import assert from "node:assert/strict";
import test from "node:test";

import { nextPollDelay } from "./sync-policy.ts";

test("画面非表示時はpoll間隔を10秒以上にする", () => {
  assert.equal(nextPollDelay(1000, { hidden: true, failures: 0 }), 10000);
});

test("同期失敗時は指数バックオフし最大30秒に制限する", () => {
  assert.equal(nextPollDelay(1000, { hidden: false, failures: 1 }), 2000);
  assert.equal(nextPollDelay(1000, { hidden: false, failures: 10 }), 30000);
});

import assert from "node:assert/strict";
import test from "node:test";

import { withDeviceLock, type LockManagerPort } from "./locks.ts";

test("端末ロック内で処理を実行する", async () => {
  const manager: LockManagerPort = {
    request: async (_name, _options, callback) => callback(),
  };
  assert.equal(await withDeviceLock("sync", async () => "done", 100, manager), "done");
});

test("ロック待機がタイムアウトしたらAbortErrorを返す", async () => {
  const manager: LockManagerPort = {
    request: (_name, options) =>
      new Promise((_resolve, reject) => {
        options.signal.addEventListener("abort", () =>
          reject(new DOMException("Timed out", "AbortError")),
        );
      }),
  };
  await assert.rejects(
    withDeviceLock("sync", async () => undefined, 5, manager),
    (error: unknown) => error instanceof DOMException && error.name === "AbortError",
  );
});

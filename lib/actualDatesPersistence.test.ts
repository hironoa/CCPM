import assert from "node:assert/strict";
import { test } from "node:test";
import { LocalStorageAdapter } from "./storage/local-adapter.ts";
import { buildBackup, parseBackup, serializeBackup } from "./projectBackup.ts";
import { useStore } from "./store.ts";
import type { Task } from "./types.ts";

const task: Task = { id: "a", name: "作業", duration: 8, type: "regular", status: "done", progress: 100,
  predecessors: [], actualStartDate: "2026-12-01", actualEndDate: "2026-12-03" };
test("実績日付はブラウザ保存で文字列のまま往復する", async (t) => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const values = new Map<string, string>();
  const storage: Storage = { get length() { return values.size; }, clear: () => values.clear(),
    getItem: key => values.get(key) ?? null, key: index => [...values.keys()][index] ?? null,
    removeItem: key => { values.delete(key); }, setItem: (key, value) => { values.set(key, value); } };
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: storage });
  t.after(() => { if (previous) Object.defineProperty(globalThis, "localStorage", previous); else Reflect.deleteProperty(globalThis, "localStorage"); });
  const adapter = new LocalStorageAdapter();
  await adapter.saveProject("actual", "実績日付", { tasks: [task] });
  assert.deepEqual(await adapter.loadProject("actual"), { tasks: [task] });
});
test("実績日付はpayload・バックアップの書き出しと解析で残る", () => {
  const backup = buildBackup({ ...useStore.getState(), tasks: [task], project: { id: "actual", name: "実績日付" }, globalUsers: [] });
  const result = parseBackup(serializeBackup(backup));
  assert.equal(result.ok, true);
  if (result.ok) assert.deepEqual(result.backup.projects[0].data.tasks, [task]);
});

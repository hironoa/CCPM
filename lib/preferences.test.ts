import assert from "node:assert/strict";
import test from "node:test";
import {
  defaultPreferences,
  getOrCreateDeviceId,
  loadPreferences,
  preferenceKey,
  resolveResourceId,
  savePreferences,
} from "./preferences.ts";

class MemoryStorage implements Storage {
  private readonly values = new Map<string, string>();

  constructor(initial: Record<string, string> = {}) {
    Object.entries(initial).forEach(([key, value]) => this.values.set(key, value));
  }

  get length() {
    return this.values.size;
  }

  clear() {
    this.values.clear();
  }

  getItem(key: string) {
    return this.values.get(key) ?? null;
  }

  key(index: number) {
    return [...this.values.keys()][index] ?? null;
  }

  removeItem(key: string) {
    this.values.delete(key);
  }

  setItem(key: string, value: string) {
    this.values.set(key, value);
  }
}

test("利用者とプロジェクトごとに表示設定キーを分ける", () => {
  assert.equal(preferenceKey("u1", "p1"), "ccpm_preferences_u1_p1");
  assert.notEqual(preferenceKey("u1", "p1"), preferenceKey("u2", "p1"));
});

test("表示設定を保存して復元する", () => {
  const storage = new MemoryStorage();
  const preferences = {
    ...defaultPreferences,
    activeView: "gantt" as const,
    expandedTaskIds: ["task-1"],
  };

  savePreferences(storage, "u1", "p1", preferences);

  assert.deepEqual(loadPreferences(storage, "u1", "p1"), preferences);
});

test("壊れたJSONは既定値へ戻す", () => {
  const storage = new MemoryStorage({ ccpm_preferences_u1_p1: "{" });
  assert.deepEqual(loadPreferences(storage, "u1", "p1"), defaultPreferences);
});

test("deviceIdを一度だけ生成して端末へ保存する", () => {
  const storage = new MemoryStorage();
  const createId = () => "00000000-0000-4000-8000-000000000001";

  assert.equal(getOrCreateDeviceId(storage, createId), createId());
  assert.equal(getOrCreateDeviceId(storage, () => "別のID"), createId());
  assert.equal(storage.getItem("ccpm_device_id"), createId());
});

test("GlobalUser.idからプロジェクト内Resource.idを解決する", () => {
  const resources = [
    { id: "r1", name: "山田", capacity: 8, globalUserId: "u1" },
  ];

  assert.equal(resolveResourceId(resources, "u1"), "r1");
  assert.equal(resolveResourceId(resources, "u2"), null);
});

import assert from "node:assert/strict";
import test from "node:test";
import {
  defaultPreferences,
  getOrCreateDeviceId,
  loadPreferences,
  loadTodayResourceId,
  loadSidebarOpen,
  preferenceKey,
  resolveResourceId,
  savePreferences,
  saveTodayResourceId,
  saveSidebarOpen,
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

test("サイドバーの開閉状態を保存して復元する", () => {
  const storage = new MemoryStorage();

  saveSidebarOpen(storage, true);
  assert.equal(loadSidebarOpen(storage), true);

  saveSidebarOpen(storage, false);
  assert.equal(loadSidebarOpen(storage), false);
});

test("サイドバーの開閉状態が未保存ならfallbackを返す", () => {
  const storage = new MemoryStorage();

  assert.equal(loadSidebarOpen(storage), true);
  assert.equal(loadSidebarOpen(storage, false), false);
});

test("壊れたサイドバーの開閉状態はfallbackを返す", () => {
  const storage = new MemoryStorage({ ccpm_sidebar_open: "yes" });

  assert.equal(loadSidebarOpen(storage, false), false);
});

test("サイドバーの開閉状態の読み込みが例外でもfallbackを返す", () => {
  class ThrowingGetStorage extends MemoryStorage {
    override getItem(_key: string): string | null {
      throw new Error("読み込みに失敗しました");
    }
  }

  assert.equal(loadSidebarOpen(new ThrowingGetStorage(), false), false);
});

test("サイドバーの開閉状態の保存が例外でも送出しない", () => {
  class ThrowingSetStorage extends MemoryStorage {
    override setItem(_key: string, _value: string): void {
      throw new Error("保存に失敗しました");
    }
  }

  assert.doesNotThrow(() => saveSidebarOpen(new ThrowingSetStorage(), false));
});

test("きょうの選択担当者は既存の設定JSONを変えず、利用者・プロジェクト別に保存する", () => {
  const storage = new MemoryStorage();
  savePreferences(storage, "u1", "p1", defaultPreferences);
  const before = storage.getItem(preferenceKey("u1", "p1"));
  saveTodayResourceId(storage, "u1", "p1", "b");
  assert.equal(loadTodayResourceId(storage, "u1", "p1"), "b");
  assert.equal(loadTodayResourceId(storage, "u2", "p1"), null);
  assert.equal(loadTodayResourceId(storage, "u1", "p2"), null);
  assert.equal(storage.getItem(preferenceKey("u1", "p1")), before);
  savePreferences(storage, "u1", "p1", { ...defaultPreferences, activeView: "today" });
  assert.equal(loadTodayResourceId(storage, "u1", "p1"), "b");
});

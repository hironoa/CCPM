import test from "node:test";
import assert from "node:assert/strict";
import {
  TASK_STATUS_BADGE_CLASS,
  TASK_STATUS_DOT_CLASS,
  TASK_STATUS_LABEL,
  TASK_STATUS_SURFACE_CLASS,
  TASK_STATUS_TEXT_CLASS,
} from "./taskStatus.ts";

const TASK_STATUS_KEYS = ["todo", "in_progress", "on_hold", "done"];

const TASK_STATUS_CONSTANTS = {
  TASK_STATUS_LABEL,
  TASK_STATUS_BADGE_CLASS,
  TASK_STATUS_TEXT_CLASS,
  TASK_STATUS_SURFACE_CLASS,
  TASK_STATUS_DOT_CLASS,
};

test("すべてのタスクステータス定義が4つのステータスを漏れなく持つ", () => {
  const expectedKeys = [...TASK_STATUS_KEYS].sort();

  for (const [name, values] of Object.entries(TASK_STATUS_CONSTANTS)) {
    assert.deepEqual(Object.keys(values).sort(), expectedKeys, name);
  }
});

test("タスクステータスのラベルを定義どおりに返す", () => {
  assert.deepEqual(TASK_STATUS_LABEL, {
    todo: "未着手",
    in_progress: "進行中",
    on_hold: "保留/待ち",
    done: "完了",
  });
});

test("タスクステータス定義にemeraldの色を含めない", () => {
  for (const values of Object.values(TASK_STATUS_CONSTANTS)) {
    for (const value of Object.values(values)) {
      assert.equal(value.includes("emerald"), false);
    }
  }
});

test("タスクステータス定義に動的または空のクラス名を含めない", () => {
  for (const values of Object.values(TASK_STATUS_CONSTANTS)) {
    for (const value of Object.values(values)) {
      assert.equal(value.includes("${"), false);
      assert.notEqual(value, "");
    }
  }
});

import test from "node:test";
import assert from "node:assert/strict";
import {
  BUFFER_TYPE_LABEL,
  describeBufferConfigChange,
} from "./bufferConfigNotice.ts";

test("CCPMモードが無効なら他の値にかかわらず変更なしを返す", () => {
  assert.deepEqual(
    describeBufferConfigChange({
      enableCcpmMode: false,
      currentType: "endDate",
      currentRatio: 25,
      nextRatio: 50,
    }),
    { kind: "none" },
  );
});

test("終了日方式は比率方式への変更を通知する", () => {
  assert.deepEqual(
    describeBufferConfigChange({
      enableCcpmMode: true,
      currentType: "endDate",
      currentRatio: 50,
      nextRatio: 40,
    }),
    {
      kind: "type",
      fromLabel: "終了日",
      toLabel: "比率",
      ratio: 40,
    },
  );
});

test("時間方式は時間という変更元ラベルを返す", () => {
  const change = describeBufferConfigChange({
    enableCcpmMode: true,
    currentType: "hours",
    currentRatio: 50,
    nextRatio: 40,
  });

  assert.equal(change.kind, "type");
  if (change.kind === "type") {
    assert.equal(change.fromLabel, "時間");
  }
});

test("比率方式で比率が同じなら変更なしを返す", () => {
  assert.deepEqual(
    describeBufferConfigChange({
      enableCcpmMode: true,
      currentType: "ratio",
      currentRatio: 50,
      nextRatio: 50,
    }),
    { kind: "none" },
  );
});

test("比率方式で比率が異なれば両方の比率を返す", () => {
  assert.deepEqual(
    describeBufferConfigChange({
      enableCcpmMode: true,
      currentType: "ratio",
      currentRatio: 25,
      nextRatio: 50,
    }),
    {
      kind: "ratio",
      fromRatio: 25,
      toRatio: 50,
    },
  );
});

test("未知の方式は例外を投げず元の文字列をラベルに使う", () => {
  const input = {
    enableCcpmMode: true,
    currentType: "unknown",
    currentRatio: 50,
    nextRatio: 40,
  };

  assert.doesNotThrow(() => describeBufferConfigChange(input));
  const change = describeBufferConfigChange(input);

  assert.equal(change.kind, "type");
  if (change.kind === "type") {
    assert.equal(change.fromLabel, "unknown");
  }
});

test("バッファ方式ラベルは画面表示と一致する", () => {
  assert.deepEqual(BUFFER_TYPE_LABEL, {
    ratio: "比率",
    hours: "時間",
    endDate: "終了日",
  });
});

import test from "node:test";
import assert from "node:assert/strict";
import {
  FEVER_ZONE_LABEL,
  resolveFeverZone,
} from "./feverZone.ts";

const defaultThresholds = {
  startRed: 10,
  startYellow: 5,
  endRed: 80,
  endYellow: 60,
};

test("進捗0%・消費0%は安全", () => {
  assert.equal(
    resolveFeverZone({
      ccProgress: 0,
      bufferConsumption: 0,
      thresholds: defaultThresholds,
    }),
    "safe",
  );
});

test("進捗0%で緑の上限ちょうどは安全", () => {
  assert.equal(
    resolveFeverZone({
      ccProgress: 0,
      bufferConsumption: 5,
      thresholds: defaultThresholds,
    }),
    "safe",
  );
});

test("進捗0%で緑の上限を少し超えると注意", () => {
  assert.equal(
    resolveFeverZone({
      ccProgress: 0,
      bufferConsumption: 5.1,
      thresholds: defaultThresholds,
    }),
    "warning",
  );
});

test("進捗0%で黄の上限ちょうどは注意", () => {
  assert.equal(
    resolveFeverZone({
      ccProgress: 0,
      bufferConsumption: 10,
      thresholds: defaultThresholds,
    }),
    "warning",
  );
});

test("進捗0%で黄の上限を超えると危険", () => {
  assert.equal(
    resolveFeverZone({
      ccProgress: 0,
      bufferConsumption: 10.1,
      thresholds: defaultThresholds,
    }),
    "danger",
  );
});

test("進捗100%で消費60%は安全", () => {
  assert.equal(
    resolveFeverZone({
      ccProgress: 100,
      bufferConsumption: 60,
      thresholds: defaultThresholds,
    }),
    "safe",
  );
});

test("進捗100%で消費70%は注意", () => {
  assert.equal(
    resolveFeverZone({
      ccProgress: 100,
      bufferConsumption: 70,
      thresholds: defaultThresholds,
    }),
    "warning",
  );
});

test("進捗100%で消費90%は危険", () => {
  assert.equal(
    resolveFeverZone({
      ccProgress: 100,
      bufferConsumption: 90,
      thresholds: defaultThresholds,
    }),
    "danger",
  );
});

test("進捗50%では緑の上限32.5%まで安全", () => {
  assert.equal(
    resolveFeverZone({
      ccProgress: 50,
      bufferConsumption: 32.5,
      thresholds: defaultThresholds,
    }),
    "safe",
  );
});

test("進捗50%では黄の上限45%まで注意", () => {
  assert.equal(
    resolveFeverZone({
      ccProgress: 50,
      bufferConsumption: 45,
      thresholds: defaultThresholds,
    }),
    "warning",
  );
});

test("進捗-10%は進捗0%と同じ境界を使う", () => {
  const zeroProgressZone = resolveFeverZone({
    ccProgress: 0,
    bufferConsumption: 5.1,
    thresholds: defaultThresholds,
  });

  assert.equal(
    resolveFeverZone({
      ccProgress: -10,
      bufferConsumption: 5.1,
      thresholds: defaultThresholds,
    }),
    zeroProgressZone,
  );
});

test("進捗150%は進捗100%と同じ境界を使う", () => {
  const completedProgressZone = resolveFeverZone({
    ccProgress: 100,
    bufferConsumption: 70,
    thresholds: defaultThresholds,
  });

  assert.equal(
    resolveFeverZone({
      ccProgress: 150,
      bufferConsumption: 70,
      thresholds: defaultThresholds,
    }),
    completedProgressZone,
  );
});

test("フィーバーゾーンのラベルは画面表示と一致する", () => {
  assert.deepEqual(FEVER_ZONE_LABEL, {
    safe: "安全",
    warning: "注意",
    danger: "危険",
  });
});

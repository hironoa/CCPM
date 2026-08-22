import assert from "node:assert/strict";
import test from "node:test";
import {
  canPinMore,
  countPinned,
  pruneVersions,
} from "./versionHistory.ts";

type Version = {
  id: string;
  pinned?: boolean;
};

const createVersions = (length: number, pinnedIndexes = new Set<number>()) =>
  Array.from({ length }, (_, index): Version => ({
    id: `version-${index}`,
    ...(pinnedIndexes.has(index) ? { pinned: true } : {}),
  }));

test("ピン留めがなく50件以下なら同じ内容を返す", () => {
  const versions = createVersions(50);

  const result = pruneVersions(versions);

  assert.deepEqual(result, versions);
  assert.notStrictEqual(result, versions);
});

test("ピン留めがなく60件なら新しい50件だけを残す", () => {
  const versions = createVersions(60);

  const result = pruneVersions(versions);

  assert.deepEqual(
    result.map((version) => version.id),
    Array.from({ length: 50 }, (_, index) => `version-${index + 10}`),
  );
});

test("古い版がピン留めされていれば上限を超えても残す", () => {
  const versions = createVersions(60, new Set([0]));

  const result = pruneVersions(versions);

  assert.deepEqual(
    result.map((version) => version.id),
    ["version-0", ...Array.from({ length: 50 }, (_, index) => `version-${index + 10}`)],
  );
});

test("ピン留めした版を集約せず時系列順を保つ", () => {
  const versions = createVersions(60, new Set([1, 20]));

  const result = pruneVersions(versions);

  assert.deepEqual(
    result.map((version) => version.id),
    ["version-1", ...Array.from({ length: 51 }, (_, index) => `version-${index + 9}`)],
  );
});

test("元の配列を書き換えない", () => {
  const versions = createVersions(60, new Set([0]));
  const original = versions.map((version) => ({ ...version }));

  pruneVersions(versions);

  assert.deepEqual(versions, original);
});

test("ピン留めの件数上限を判定する", () => {
  const nineteenPinned = createVersions(19, new Set(Array.from({ length: 19 }, (_, index) => index)));
  const twentyPinned = createVersions(20, new Set(Array.from({ length: 20 }, (_, index) => index)));

  assert.equal(countPinned(nineteenPinned), 19);
  assert.equal(canPinMore(nineteenPinned), true);
  assert.equal(countPinned(twentyPinned), 20);
  assert.equal(canPinMore(twentyPinned), false);
});

test("pinned が undefined の要素はピン留めなしとして扱う", () => {
  const versions = Array.from({ length: 51 }, (_, index): Version => ({
    id: `version-${index}`,
    pinned: undefined,
  }));

  const result = pruneVersions(versions);

  assert.equal(countPinned(versions), 0);
  assert.equal(canPinMore(versions), true);
  assert.deepEqual(
    result.map((version) => version.id),
    Array.from({ length: 50 }, (_, index) => `version-${index + 1}`),
  );
});

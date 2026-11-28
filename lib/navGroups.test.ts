import assert from "node:assert/strict";
import test from "node:test";
import {
  ALL_NAV_ITEM_IDS,
  NAV_GROUPS,
  type NavItemId,
} from "./navGroups.ts";

const expectedNavItemIds: readonly NavItemId[] = [
  "today",
  "dashboard",
  "wbs",
  "pert",
  "gantt",
  "kanban",
  "timesheet",
  "scrum",
  "resources",
  "evm",
  "fever",
  "logs",
  "versions",
  "conflicts",
];

test("ナビゲーション項目はグループ間で重複しない", () => {
  const itemIds = NAV_GROUPS.flatMap((group) => group.items);

  assert.equal(new Set(itemIds).size, itemIds.length);
});

test("全ナビゲーション項目は14件である", () => {
  assert.equal(ALL_NAV_ITEM_IDS.length, 14);
});

test("全ナビゲーション項目には14種類すべてが含まれる", () => {
  assert.deepEqual(ALL_NAV_ITEM_IDS, expectedNavItemIds);
});

test("先頭の組は見出しなしできょう・ダッシュボードの順である", () => {
  assert.equal(NAV_GROUPS[0].label, null);
  assert.deepEqual(NAV_GROUPS[0].items, ["today", "dashboard"]);
});

test("conflictsは最後の組に含まれる", () => {
  const lastGroup = NAV_GROUPS[NAV_GROUPS.length - 1];

  assert.ok(lastGroup.items.includes("conflicts"));
});

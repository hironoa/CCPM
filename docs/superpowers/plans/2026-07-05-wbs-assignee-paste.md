# WBS Assignee Paste Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** WBSの担当列へ担当者名を貼り付けると、対応する担当者の設定または未割当化が行われるようにする。

**Architecture:** 担当者名から `resourceId` を解決する副作用のない関数を `lib/wbsClipboard.ts` に置き、Node標準テストで変換規則を固定する。`WbsView` の既存貼り付け変換はこの関数だけを呼び、単一セル・範囲・表形式の全経路で同じ規則を使う。

**Tech Stack:** TypeScript、React、Node.js test runner、Next.js

---

### Task 1: 担当者貼り付け値の解決

**Files:**
- Create: `lib/wbsClipboard.ts`
- Create: `lib/wbsClipboard.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
import assert from "node:assert/strict";
import test from "node:test";
import { resolveAssigneePaste } from "./wbsClipboard.ts";

const resources = [
  { id: "r1", name: "山田" },
  { id: "r2", name: "佐藤" },
];

test("担当者名と完全一致するresourceIdを返す", () => {
  assert.equal(resolveAssigneePaste("山田", resources), "r1");
});

test("空欄または未割当は担当解除として解決する", () => {
  assert.equal(resolveAssigneePaste("", resources), undefined);
  assert.equal(resolveAssigneePaste("未割当", resources), undefined);
});

test("存在しない担当者名は変更対象にしない", () => {
  assert.equal(resolveAssigneePaste("鈴木", resources), null);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --experimental-strip-types --test lib/wbsClipboard.test.ts`
Expected: FAIL because `lib/wbsClipboard.ts` does not exist.

- [ ] **Step 3: Write minimal implementation**

```ts
interface AssigneeResource {
  id: string;
  name: string;
}

export const resolveAssigneePaste = (
  value: string,
  resources: AssigneeResource[],
): string | undefined | null => {
  if (value === "" || value === "未割当") return undefined;
  return resources.find((resource) => resource.name === value)?.id ?? null;
};
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --experimental-strip-types --test lib/wbsClipboard.test.ts`
Expected: 3 tests PASS.

### Task 2: WBS貼り付け処理への接続

**Files:**
- Modify: `components/WbsView.tsx:1-25,830-880`

- [ ] **Step 1: Import the resolver**

```ts
import { resolveAssigneePaste } from "@/lib/wbsClipboard";
```

- [ ] **Step 2: Add the assignee conversion branch**

`parsePastedValue` の `switch` に次を追加する。

```ts
case "assignee": {
  const resourceId = resolveAssigneePaste(valStr, resources);
  if (resourceId !== null) updates.resourceId = resourceId;
  break;
}
```

- [ ] **Step 3: Run focused and full automated tests**

Run: `npm test`
Expected: all tests PASS.

### Task 3: 静的検査と実挙動確認

**Files:**
- Verify: `components/WbsView.tsx`
- Verify: `lib/wbsClipboard.ts`
- Verify: `lib/wbsClipboard.test.ts`

- [ ] **Step 1: Run static verification**

Run: `npm run lint && npm run build && git diff --check`
Expected: all commands exit 0.

- [ ] **Step 2: Verify in the browser**

Run: `npm run dev`

WBSで担当者設定済みセルをコピーし、別の子タスクの担当セルへ貼り付ける。単一セルと複数行で担当が更新されること、`未割当` の貼り付けで解除されること、不明な担当者名では変更されないことを確認する。保存後に再読み込みし、担当が維持されることを確認する。

- [ ] **Step 3: Stop the development server and inspect the worktree**

Run: `git status --short`
Expected: 実装対象ファイルと計画書以外の生成物が残っていない。

- [ ] **Step 4: Commit the fix**

```bash
git add components/WbsView.tsx lib/wbsClipboard.ts lib/wbsClipboard.test.ts docs/superpowers/plans/2026-07-05-wbs-assignee-paste.md
git commit -m "fix(wbs): 担当列の貼り付けを有効化"
```

# PR #1 レビュー修正 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** PR #1の機能修正を維持しつつ、`on_hold` の重複表示、不要な空白・改行差分、未解決レビューthreadを解消する。

**Architecture:** 新規Daily Scrumレコード生成時の分類条件だけを変更し、`on_hold` を「保留・待ち」にだけ分類する。既存のCRLF復元作業は破棄せず、必要な意味差分を再適用してPR差分を最小化する。

**Tech Stack:** Next.js、React、TypeScript、Zustand、Tailwind CSS、GitHub CLI

---

## 変更対象

- `lib/store.ts`: `on_hold` の予定・保留重複と行末空白を修正
- `components/WbsView.tsx`: CRLFを維持し、WBSの `on_hold` 対応を保持
- `components/TimelineTaskRow.tsx`: CRLFを維持し、`on_hold` バッジを保持
- `components/DailyScrumView.tsx`: PR追加行の行末空白を除去
- `components/DashboardView.tsx`: PR追加行の行末空白を除去
- `components/KanbanView.tsx`: PR追加行の行末空白を除去
- `components/TimesheetView.tsx`: PR追加行の行末空白を除去

> **保護対象:** `WbsView.tsx` と `TimelineTaskRow.tsx` の未コミット差分はCRLF復元作業を含む。`git restore`、`git checkout --`、`git reset --hard` で破棄しない。

### Task 1: `on_hold` の重複表示をRED→GREENで修正する

**Files:**

- Modify: `lib/store.ts:2243-2258`
- Verify: `components/DailyScrumView.tsx`

- [ ] **Step 1: 既存dirty差分を記録する**

Run:

```bash
git status --short
git diff --numstat -- components/WbsView.tsx components/TimelineTaskRow.tsx
git diff -- lib/store.ts
```

Expected: WBSとTimelineの未コミット差分だけが存在し、`lib/store.ts` は未変更。

- [ ] **Step 2: 修正前の重複をブラウザで再現する（RED）**

`npm run dev` で起動し、日程範囲内かつ担当者設定済みのタスクを `on_hold` にする。Daily Scrumで未作成の日付を開く。

Expected: 同じタスクが同じ担当者の「今日やること」と「保留・待ち」の両方へ表示される。

- [ ] **Step 3: `scheduledTasks` から `on_hold` を除外する**

`lib/store.ts` の条件を次の最小差分にする。

```ts
if (
  t.resourceId !== r.id ||
  t.type === "project_buffer" ||
  t.type === "feeding_buffer" ||
  t.status === "done" ||
  t.status === "on_hold"
) return false;
```

`blockedTasks` の `t.status === "on_hold"` は維持する。

- [ ] **Step 4: 同じ操作で重複解消を確認する（GREEN）**

別の未作成日付を開く。

Expected: `on_hold` タスクは「保留・待ち」だけへ表示され、「今日やること」には表示されない。再読み込み後も同じ分類を維持する。

- [ ] **Step 5: 機能修正をコミットする**

```bash
git diff --check -- lib/store.ts
git add lib/store.ts
git diff --cached --check
git diff --cached
git commit -m "fix(daily-scrum): 保留タスクの予定重複を解消"
```

### Task 2: CRLFを維持してWBS・Timelineの意味差分だけを残す

**Files:**

- Modify: `components/WbsView.tsx:1093-1097, 2151-2204`
- Modify: `components/TimelineTaskRow.tsx:319-337`

- [ ] **Step 1: 改行と意味差分を確認する**

```bash
file components/WbsView.tsx components/TimelineTaskRow.tsx
git diff --numstat -- components/WbsView.tsx components/TimelineTaskRow.tsx
git diff --ignore-space-at-eol -- components/WbsView.tsx components/TimelineTaskRow.tsx
```

- [ ] **Step 2: WBSの `on_hold` 対応を最小パッチで再適用する**

次の4点だけをCRLFを維持して戻す。

```ts
statuses: ["todo", "in_progress", "on_hold"]
{ id: "on_hold", label: "保留/待ち" }
```

```tsx
<option value="on_hold">保留/待ち</option>
```

```ts
st === "on_hold"
  ? task.progress
  : task.progress === 100 || task.progress === 0
    ? 50
    : task.progress
```

表示色と表示文言にも既存PRと同じ `on_hold` 分岐を残す。

- [ ] **Step 3: Timelineの `on_hold` バッジを最小パッチで再適用する**

```tsx
: task.status === "on_hold"
  ? "bg-orange-100 text-orange-700"
  : "bg-slate-100 text-slate-600"
```

```tsx
: task.status === "on_hold"
  ? "保留/待ち"
  : "未着手"
```

- [ ] **Step 4: 不要な全行差分が消えたことを確認する**

```bash
git diff --numstat origin/main...HEAD -- components/WbsView.tsx components/TimelineTaskRow.tsx
git diff --ignore-space-at-eol origin/main...HEAD -- components/WbsView.tsx components/TimelineTaskRow.tsx
```

Expected: 差分はWBSの `on_hold` 対応とTimelineバッジに限定され、数千行規模の改行差分がない。

### Task 3: PR追加行のtrailing whitespaceだけを除去する

**Files:**

- Modify: `components/DailyScrumView.tsx`
- Modify: `components/DashboardView.tsx`
- Modify: `components/KanbanView.tsx`
- Modify: `components/TimesheetView.tsx`
- Modify: `lib/store.ts`

- [ ] **Step 1: 対象を列挙する**

```bash
git diff --check da52183c...HEAD -- components/DailyScrumView.tsx components/DashboardView.tsx components/KanbanView.tsx components/TimesheetView.tsx lib/store.ts
```

Expected: 68件のtrailing whitespaceを確認できる。

- [ ] **Step 2: 指摘された追加行の行末空白だけを除去する**

`apply_patch` または行末空白だけを対象にする機械的処理を使い、ロジック・インデント幅・引用符・改行方式を変更しない。

- [ ] **Step 3: 空白エラー解消を確認する**

```bash
git diff --check da52183c -- components/DailyScrumView.tsx components/DashboardView.tsx components/KanbanView.tsx components/TimesheetView.tsx lib/store.ts
```

Expected: 出力なし、exit code 0。

### Task 4: 静的検査・ビルド・ブラウザ回帰を実施する

- [ ] **Step 1: 静的検査とビルドを実行する**

```bash
npm run lint
npm run build
```

Expected: 両方exit code 0。

- [ ] **Step 2: PR全体の差分を検査する**

```bash
git diff --check da52183c..HEAD
git diff --stat da52183c..HEAD
git diff --numstat da52183c..HEAD -- components/WbsView.tsx components/TimelineTaskRow.tsx
```

Expected: diff-checkは出力なし。WBSとTimelineに全行改行差分なし。

- [ ] **Step 3: ブラウザで保存・再読み込みを確認する**

`on_hold` が「保留・待ち」のみに表示されること、前回の8件に回帰がないこと、保存後の再読み込みでも状態を維持することを確認する。

- [ ] **Step 4: 負のUTCオフセットを確認する**

```bash
TZ=America/Los_Angeles npm run dev
```

Expected: Daily Scrumの日付移動が1日単位で正しく動く。

### Task 5: コミット・push・PR更新を行う

- [ ] **Step 1: 残差分を確認してコミットする**

```bash
git status --short
git diff --check
git diff --stat
git add components/DailyScrumView.tsx components/DashboardView.tsx components/KanbanView.tsx components/TimesheetView.tsx components/WbsView.tsx components/TimelineTaskRow.tsx lib/store.ts
git diff --cached --check
git diff --cached --stat
git commit -m "fix(review): PRレビューの残件を整理"
```

- [ ] **Step 2: コミット後に再検証する**

```bash
npm run lint
npm run build
git diff --check da52183c..HEAD
git status --short
```

Expected: lint、build、diff-checkが成功し、作業ツリーがclean。

- [ ] **Step 3: PRブランチへpushする**

```bash
git push origin HEAD
```

- [ ] **Step 4: PRへ結果コメントを追加する**

修正内容、検証結果、ブラウザ確認、残件の有無をPR #1の会話欄へ記録する。

- [ ] **Step 5: 対応済みレビューthreadを解決する**

thread-awareな一覧を再取得し、コードと検証で対応済みと確認できたthreadだけをResolveする。

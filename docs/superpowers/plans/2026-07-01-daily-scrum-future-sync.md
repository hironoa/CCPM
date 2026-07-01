# Daily Scrum Future Record Sync Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 当日以降のデイリースクラム表示時に、保存済みの日別記録へ最新の保留・完了状態を差分反映する。

**Architecture:** `lib/store.ts` に指定日の記録を現在のタスク状態と同期するアクションを追加し、`DailyScrumView` の日付初期化時に今日以降だけ呼び出す。同期は既存配列の順序、手動予定、目標を維持し、内容が変化した場合だけ保存する。

**Tech Stack:** TypeScript、Zustand、React、Next.js 14

---

### Task 1: 日別記録の差分同期アクション

**Files:**
- Modify: `lib/store.ts:231-233`
- Modify: `lib/store.ts:2229-2290`

- [ ] **Step 1: State インターフェースへ同期アクションを追加する**

```ts
syncDailyScrumRecord: (date: string, today: string) => void;
```

- [ ] **Step 2: 既存記録だけを対象にする同期処理を実装する**

各リソースの既存計画について、次の順に新しい配列を作る。

```ts
const activeTaskIds = new Set(
  state.tasks
    .filter(t => t.resourceId === resourceId && t.status !== "done")
    .map(t => t.id),
);
const onHoldTaskIds = state.tasks
  .filter(t => t.resourceId === resourceId && t.status === "on_hold")
  .map(t => t.id);

const plannedTaskIds = plan.plannedTaskIds.filter(
  id => activeTaskIds.has(id) && !onHoldTaskIds.includes(id),
);
const blockedTaskIds = [
  ...plan.blockedTaskIds.filter(id => activeTaskIds.has(id) && onHoldTaskIds.includes(id)),
  ...onHoldTaskIds.filter(id => !plan.blockedTaskIds.includes(id)),
];
```

`date < today` または記録が存在しない場合は何もしない。全リソースを処理し、配列内容が同一なら `set` と `saveData` を呼ばない。これにより過去記録、目標、既存順序を保持し、保存ループを防ぐ。

- [ ] **Step 3: 静的検査を行う**

Run: `npm run lint`

Expected: エラーなし。既存の環境不具合で実行不能なら、エラー全文と今回差分との関係を記録する。

- [ ] **Step 4: 差分を確認する**

Run: `git diff --check && git diff -- lib/store.ts`

Expected: 空白エラーがなく、変更が同期アクションに限定されている。

### Task 2: 当日以降の表示時に同期する

**Files:**
- Modify: `components/DailyScrumView.tsx:424-449`

- [ ] **Step 1: ストアから同期アクションを取得する**

```ts
const {
  tasks,
  resources,
  feverHistory,
  feverZones,
  taskStatusLogs,
  dailyLogs,
  getOrCreateDailyScrumRecord,
  syncDailyScrumRecord,
  updateDailyScrumPlan,
  updateTask,
} = useStore();
```

- [ ] **Step 2: 記録作成後に当日以降だけ同期する**

```ts
useEffect(() => {
  getOrCreateDailyScrumRecord(dateStr);
  const today = toLocalDateStr(new Date());
  if (dateStr >= today) syncDailyScrumRecord(dateStr, today);

  const prevDate = parseLocalDate(dateStr);
  prevDate.setDate(prevDate.getDate() - 1);
  getOrCreateDailyScrumRecord(toLocalDateStr(prevDate));
}, [dateStr, getOrCreateDailyScrumRecord, syncDailyScrumRecord]);
```

- [ ] **Step 3: 本番ビルドを行う**

Run: `npm run build`

Expected: TypeScriptおよびNext.jsビルド成功。

### Task 3: ブラウザで動作と永続化を確認する

**Files:**
- Verify: `components/DailyScrumView.tsx`
- Verify: `lib/store.ts`

- [ ] **Step 1: 開発サーバーを起動する**

Run: `npm run dev`

Expected: ローカルURLでアプリが表示される。

- [ ] **Step 2: 当日以降の同期を確認する**

1. 明日の日付を一度表示し、予定の並び替えと目標入力を行う。
2. 今日へ戻り、対象タスクを「保留・待ち」へ移動する。
3. 明日を再表示し、対象タスクが「保留・待ち」に一度だけ表示されることを確認する。
4. 既存の並び順、手動予定、目標が維持されることを確認する。
5. 対象タスクを保留解除して明日を再表示し、「保留・待ち」から消えることを確認する。
6. 対象タスクを完了して再表示し、両一覧から消えることを確認する。

- [ ] **Step 3: 過去記録と再読み込みを確認する**

1. 過去日を表示し、現在のタスク状態によって内容が書き換わらないことを確認する。
2. ページを再読み込みし、当日以降の同期結果、並び順、目標が維持されることを確認する。
3. 同じ日付を繰り返し表示し、重複や連続保存が起きないことを確認する。

- [ ] **Step 4: 最終検証を行う**

Run: `npm run lint && npm run build && git diff --check`

Expected: すべて成功。自動テスト基盤は未導入のため、存在しない `npm test` は実行しない。

- [ ] **Step 5: 開発サーバーを停止し、生成物を確認する**

Run: `git status --short`

Expected: 開発サーバーが停止し、今回のソース差分以外に新しい生成物が残っていない。

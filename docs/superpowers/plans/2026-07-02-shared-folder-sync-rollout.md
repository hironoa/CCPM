# Shared Folder Sync Integration and Rollout Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 同期エンジンをZustandと各ビューへ接続し、競合解決、旧形式移行、最大10端末相当の検証を経て共同編集を有効化する。

**Architecture:** `WorkspaceSyncService` がpolling、outbox送信、snapshot再構築を統括し、storeへ外部操作を適用する。共有アクションは操作生成を一箇所へ集約し、LocalStorage時は従来保存、共同編集時はoutbox経由に分岐する。競合一覧を正本とし、各編集ビューは共通インジケーターだけを表示する。

**Tech Stack:** TypeScript、Zustand、React 18、Next.js 14、File System Access API、IndexedDB、Web Locks

---

## ファイル構成

- Create: `lib/collaboration/operation-factory.ts` — store変更から操作生成
- Create: `lib/collaboration/sync-service.ts` — polling、outbox、snapshot同期
- Create: `lib/collaboration/history.ts` — 履歴投影と復元操作生成
- Create: `lib/collaboration/migration.ts` — 旧JSONから新形式への一括移行
- Create: `components/ConflictIndicator.tsx` — 共通競合マーク
- Create: `components/ConflictCenterView.tsx` — 競合一覧・解決
- Create: `components/SyncStatus.tsx` — 同期状態表示
- Modify: `lib/store.ts`, `app/page.tsx` — 同期ライフサイクル
- Modify: `components/WbsView.tsx`, `components/GanttView.tsx`, `components/KanbanView.tsx` — 競合マーク
- Create: `scripts/generate-sync-fixture.mjs`, `docs/shared-folder-validation.md` — 多端末検証

### Task 1: Store操作をOperationへ変換する

**Files:**
- Create: `lib/collaboration/operation-factory.ts`
- Create: `lib/collaboration/operation-factory.test.ts`
- Modify: `lib/store.ts`

- [ ] **Step 1: 操作変換の失敗テストを書く**

project scopeとして `addTask`、`updateTask`、`deleteTask`、依存追加/解除、リソース、日報、ステータスログ、スクラム、フィーバー、バッファ、プロジェクト開始日、作業時間を表形式テストにする。

workspace scopeとして `createProject`、`updateProjectName`、`deleteProject`、`addGlobalUser`、`updateGlobalUser`、`deleteGlobalUser` を個別テストにする。プロジェクト作成・名称変更・削除は `{ kind: "workspace" }`、`entityType: "project"`、対象project IDの `entityId` を持つ。GlobalUser操作は `entityType: "globalUser"` と対象user IDの `entityId` を持つことを確認する。

```ts
test("predecessorsをadd/removeへ変換する", () => {
  const op = createUpdateOperation(context, "task", "t1", before, after);
  assert.deepEqual(op.changes.predecessors, { add: ["t3"], remove: ["t2"] });
});
```

- [ ] **Step 2: factoryを実装する**

factoryは `actorId`、`deviceId`、現在revision、端末連番を必須とする。計算可能な日付・critical系フィールドと個人表示設定をoperationへ含めない。

- [ ] **Step 3: storeへ単一入口を追加する**

```ts
commitSharedChange: <T>(change: SharedChange<T>) => Promise<void>;
applyRemoteOperations: (operations: CollaborationOperation[]) => void;
```

LocalStorageまたは機能フラグ無効時は `saveData()`、共同編集時はproject scopeを `changes/project_<id>/`、workspace scopeを `workspace_changes/` 用outboxへenqueueする。remote適用中は新operationを生成しない。

- [ ] **Step 4: 保存呼び出しを監査する**

Run: `rg -n "saveData\(\)" lib/store.ts components`

Expected: 共有変更は `commitSharedChange`、個人設定はpreferences保存、互換保存は明示境界だけに残る。

- [ ] **Step 5: 検証・コミットする**

Run: `npm test && npm run lint && npm run build && git diff --check`

```bash
git add lib/collaboration/operation-factory.ts lib/collaboration/operation-factory.test.ts lib/store.ts
git commit -m "feat(sync): 共有状態変更を操作ログへ変換"
```

### Task 2: バックグラウンド同期サービスを接続する

**Files:**
- Create: `lib/collaboration/sync-service.ts`
- Create: `lib/collaboration/sync-service.test.ts`
- Modify: `lib/store.ts`
- Modify: `app/page.tsx`

- [ ] **Step 1: pollingの失敗テストを書く**

Fake clockとFake adapterで、次を独立して検証する。

- project scopeの既知head確認は1秒間隔
- project scopeの新規端末・segment列挙は3秒間隔
- workspace scopeのhead確認と新規列挙は3秒間隔
- project selectorまたは利用者管理を開いた時はworkspace scopeを即時同期
- workspace変更の保存直後はworkspace scopeを即時同期
- hidden時は10秒以上、遅延時はバックオフ
- 前回未完了なら次回をスキップし、focus時は即時同期、stop時は全timerを解放

- [ ] **Step 2: Service契約を実装する**

```ts
export interface SyncServiceCallbacks {
  onOperations(operations: CollaborationOperation[]): void;
  onStatus(status: "syncing" | "synced" | "delayed" | "offline"): void;
  onConflicts(conflicts: FieldConflict[]): void;
}
```

`start(projectId)`、`stop()`、`syncNow(scope)`、`flushOutbox(scope)` を公開し、scopeごとの重複pollを禁止する。head連番が進んだ端末だけログを読む。project pollとworkspace pollは互いを待たず、同じscope内だけ直列化する。

- [ ] **Step 3: クラッシュ復旧を統合テストする**

outbox後・ログ前では再起動後にflushし、ログ後・markSent前では再送されてもoperationIdが一度だけ適用されることを検証する。

- [ ] **Step 4: appへ接続する**

共有adapter、project、userが揃った時だけproject pollを開始し、共有adapter接続後はworkspace pollも開始する。project・保存先変更とunmountで対象pollをstopする。プロジェクト選択UIと利用者管理UIを開く直前、およびworkspace operation送信直後に `syncNow({ kind: "workspace" })` を呼ぶ。同期完了前もsnapshot表示を許可する。

- [ ] **Step 5: 検証・コミットする**

Run: `npm test && npm run lint && npm run build && git diff --check`

```bash
git add lib/collaboration/sync-service.ts lib/collaboration/sync-service.test.ts lib/store.ts app/page.tsx
git commit -m "feat(sync): バックグラウンド差分同期を接続"
```

### Task 3: 競合表示と解決UIを実装する

**Files:**
- Create: `components/ConflictIndicator.tsx`
- Create: `components/ConflictCenterView.tsx`
- Create: `components/SyncStatus.tsx`
- Modify: `app/page.tsx`, `lib/store.ts`
- Modify: `components/WbsView.tsx`, `components/GanttView.tsx`, `components/KanbanView.tsx`

- [ ] **Step 1: storeへ競合状態を追加する**

```ts
conflicts: FieldConflict[];
resolveConflict: (conflictId: string, operationId: string) => Promise<void>;
syncStatus: "idle" | "syncing" | "synced" | "delayed" | "offline";
```

- [ ] **Step 2: 共通インジケーターを実装する**

```tsx
export function ConflictIndicator({ entityId, field }: Props) {
  const count = useStore(state => state.conflicts.filter(
    item => item.entityId === entityId && item.field === field,
  ).length);
  if (!count) return null;
  return <button aria-label={`未解決の競合 ${count}件`} className="text-amber-600">!</button>;
}
```

- [ ] **Step 3: 競合一覧を実装する**

タスク、項目、候補値、利用者、時刻、暫定値を表示する。候補選択は競合ID、採用operationId、解決世代を持つresolve operationを送る。競合は自動期限切れにしない。

- [ ] **Step 4: 編集中保護と同期状態を接続する**

編集中項目へremote値を適用せず、blur後に競合判定する。通常syncedは控えめにし、syncing、5秒超過、offline、outbox残件をヘッダー表示する。

- [ ] **Step 5: 検証・コミットする**

Run: `npm test && npm run lint && npm run build && git diff --check`

Browser: キーボード操作、色以外の識別、3ビューの競合件数一致を確認する。

```bash
git add components/ConflictIndicator.tsx components/ConflictCenterView.tsx components/SyncStatus.tsx components/WbsView.tsx components/GanttView.tsx components/KanbanView.tsx app/page.tsx lib/store.ts
git commit -m "feat(sync): 競合表示と解決画面を追加"
```

### Task 4: 共同編集履歴と復元を接続する

**Files:**
- Create: `lib/collaboration/history.ts`
- Create: `lib/collaboration/history.test.ts`
- Modify: `lib/store.ts`
- Modify: `components/VersionsView.tsx`

- [ ] **Step 1: 履歴の失敗テストを書く**

同時端末のversion追記がoperationIdで重複せず最大50件に収まり、時刻ではなく因果順序とoperationIdで同じ並びになることを検証する。過去version復元は全量上書きではなく、現在との差分operation群を生成することを検証する。

- [ ] **Step 2: 履歴投影を実装する**

```ts
export interface CollaborativeVersion extends ProjectVersion {
  operationIds: string[];
  revision: RevisionVector;
}
```

operation batchごとに既存 `generateDiffMessage` 相当の説明と復元用dataを保持し、50件で切る。remote batch適用時も同じversionを一度だけ追加する。

- [ ] **Step 3: 復元をoperationへ変換する**

`restoreVersion(id)` はsnapshotを直接保存せず、現在状態とversion.dataの差分をcreate/update/delete operationへ変換する。復元自体も新しいversionとして残す。

- [ ] **Step 4: 検証・コミットする**

Run: `npm test && npm run lint && npm run build && git diff --check`

```bash
git add lib/collaboration/history.ts lib/collaboration/history.test.ts lib/store.ts components/VersionsView.tsx
git commit -m "feat(sync): 共同編集履歴と復元操作を追加"
```

### Task 5: 旧形式を一括移行する

**Files:**
- Create: `lib/collaboration/migration.ts`
- Create: `lib/collaboration/migration.test.ts`
- Modify: `lib/storage/collaborative-file-adapter.ts`
- Modify: `lib/projectPayload.ts`
- Modify: `app/page.tsx`

- [ ] **Step 1: 移行の失敗テストを書く**

既存project/workspace/usersを入力し、バックアップ、不変snapshot、schemaVersion、空revision、Resource.globalUserId一意名移行、個人設定除外を検証する。同名候補が複数なら自動対応しない。

- [ ] **Step 2: dry-run可能な移行を実装する**

```ts
export interface MigrationResult {
  backupFiles: string[];
  createdFiles: string[];
  unmatchedResourceIds: string[];
  warnings: string[];
}
```

`planMigration()` は書き込まず、`executeMigration()` はバックアップ再読込後に新形式を書く。途中失敗時はformatを完了状態にしない。

- [ ] **Step 3: 新snapshotから個人設定を除外する**

新形式では `ganttSettings` と `tasks[].isExpanded` を除外する。LocalStorageと旧形式payloadは変更しない。

- [ ] **Step 4: 移行UIを接続する**

対象数、バックアップ先、未対応リソースを表示して明示実行する。未稼働前提のため旧クライアント並行運用機能は作らない。

- [ ] **Step 5: 検証・コミットする**

Run: `npm test && npm run lint && npm run build && git diff --check`

Run: `TZ=Asia/Tokyo npx tsx --test lib/collaboration/migration.test.ts && TZ=America/Los_Angeles npx tsx --test lib/collaboration/migration.test.ts`

Expected: 日付文字列とDate再水和が両タイムゾーンでずれない。

```bash
git add lib/collaboration/migration.ts lib/collaboration/migration.test.ts lib/storage/collaborative-file-adapter.ts lib/projectPayload.ts app/page.tsx
git commit -m "feat(storage): 共有データを共同編集形式へ移行"
```

### Task 6: snapshot統合とGCを接続する

**Files:**
- Modify: `lib/collaboration/sync-service.ts`
- Modify: `lib/storage/collaborative-file-adapter.ts`
- Modify: `lib/collaboration/sync-service.test.ts`
- Modify: `components/SyncStatus.tsx`

- [ ] **Step 1: 同時snapshotと全体3世代の失敗テストを書く**

10端末が同時候補を作成しても上書きせず、包含確定後はproject全体で3世代になることを検証する。workspace logは専用GC条件でのみ削除する。

- [ ] **Step 2: アイドル統合を実装する**

100操作または256KB超過時にidle callbackでsnapshotを作る。再読込・検証後だけGC候補を評価し、1回最大10ファイルを削除する。

- [ ] **Step 3: 古いoutbox UXを実装する**

GC済み世代は自動送信せず、確認付き破棄を既定にする。監査用JSONは詳細メニューに置き、自動importは作らない。

- [ ] **Step 4: 検証・コミットする**

Run: `npm test && npm run lint && npm run build && git diff --check`

```bash
git add lib/collaboration/sync-service.ts lib/collaboration/sync-service.test.ts lib/storage/collaborative-file-adapter.ts components/SyncStatus.tsx
git commit -m "feat(sync): スナップショット統合とログ整理を追加"
```

### Task 7: 最大10端末相当と実ブラウザを検証する

**Files:**
- Create: `scripts/generate-sync-fixture.mjs`
- Create: `docs/shared-folder-validation.md`

- [ ] **Step 1: fixture生成スクリプトを作る**

各端末100操作、通常5端末更新、部分包含snapshot、競合、tombstone、破損segmentを生成し、seedを固定可能にする。

Run: `node scripts/generate-sync-fixture.mjs --devices=10 --active=5 --operations=100 --seed=20260702`

- [ ] **Step 2: 自動負荷検証を行う**

head確認、ログ読込、merge、snapshot選択を100回測定しp50/p95/maxを記録する。画面反映p95が5秒以内を合格条件とする。

- [ ] **Step 3: 2ブラウザで実操作する**

別タスク、同一タスク別項目、同一項目、コメント、日報、削除、名称、利用者を同時操作する。編集中保護とblur後競合を確認する。

- [ ] **Step 4: 障害復旧を確認する**

NAS切断、権限失効、2つのクラッシュ境界、複数タブロック、空/破損segment、再接続を確認する。

- [ ] **Step 5: 記録・最終検証・コミットを行う**

`docs/shared-folder-validation.md` に環境、端末数、データ量、p95、結果を記録する。未実施は失敗扱いにする。

Run: `npm test && npm run lint && npm run build && git diff --check`

```bash
git add scripts/generate-sync-fixture.mjs docs/shared-folder-validation.md
git commit -m "test(sync): 共同編集の多端末検証を追加"
```

### Task 8: 共同編集を有効化する

**Files:**
- Modify: `lib/storage/index.ts`
- Modify: `app/page.tsx`

- [ ] **Step 1: 有効化条件を確認する**

3計画の全チェック、移行バックアップ、p95 5秒以内、2ブラウザ永続化確認が揃っていることを確認する。一つでも欠ければ有効化しない。

- [ ] **Step 2: 共有フォルダだけ新adapterへ切り替える**

LocalStorageは既存adapterを維持し、共有フォルダ選択時だけ `CollaborativeFileStorageAdapter` を有効にする。

- [ ] **Step 3: 最終検証・コミットする**

Run: `npm test && npm run lint && npm run build && git diff --check`

Browser: 再読込、別ブラウザ反映、競合解決、offline再送、表示設定分離を確認する。

```bash
git add lib/storage/index.ts app/page.tsx
git commit -m "feat(sync): 共有フォルダ共同編集を有効化"
```

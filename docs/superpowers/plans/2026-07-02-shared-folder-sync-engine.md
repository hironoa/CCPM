# Shared Folder Sync Engine Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 共有フォルダ用の操作ログ、マージ、outbox、端末別head、不変スナップショットを、UIから独立した同期エンジンとして実装する。

**Architecture:** `lib/collaboration/` に型、ベクタークロック、マージ、スナップショット選択、GC、outbox、ロックを分離する。`CollaborativePersistenceAdapter` はファイルI/Oだけを担当し、状態収束は純粋関数で行う。すべて機能フラグ配下で作り、この計画だけでは既存 `saveData()` を切り替えない。

**Tech Stack:** TypeScript、Node Test Runner、tsx、IndexedDB、Web Locks、File System Access API

---

## ファイル構成

- Create: `lib/collaboration/types.ts` — 操作、リビジョン、競合、スナップショット型
- Create: `lib/collaboration/revision.ts` — ベクタークロック比較
- Create: `lib/collaboration/merge.ts` — 操作適用と競合生成
- Create: `lib/collaboration/snapshots.ts` — 候補選択とGC判定
- Create: `lib/collaboration/outbox.ts` — IndexedDB未送信操作
- Create: `lib/collaboration/locks.ts` — Web Locksのタイムアウト付き排他
- Create: `lib/collaboration/file-layout.ts` — ファイル名とセグメント規則
- Create: `lib/collaboration/*.test.ts` — 純粋関数とクラッシュ復旧テスト
- Create: `lib/storage/collaborative-types.ts` — 共同編集アダプター契約
- Create: `lib/storage/collaborative-file-adapter.ts` — 端末ログ、head、snapshot I/O
- Modify: `lib/storage/index.ts` — capability判定と機能フラグ

### Task 1: 操作型とベクタークロックを実装する

**Files:**
- Create: `lib/collaboration/types.ts`
- Create: `lib/collaboration/revision.ts`
- Create: `lib/collaboration/revision.test.ts`

- [ ] **Step 1: 因果順序の失敗テストを書く**

```ts
test("包含、同値、同時を区別する", () => {
  assert.equal(compareRevision({ a: 2, b: 1 }, { a: 1, b: 1 }), "after");
  assert.equal(compareRevision({ a: 1 }, { a: 1 }), "equal");
  assert.equal(compareRevision({ a: 2 }, { b: 2 }), "concurrent");
});
```

- [ ] **Step 2: 失敗を確認する**

Run: `npx tsx --test --test-name-pattern="包含、同値、同時" lib/collaboration/revision.test.ts`

Expected: `compareRevision` 未定義でFAIL。

- [ ] **Step 3: 型を定義する**

```ts
export type RevisionVector = Record<string, number>;
export type OperationAction = "create" | "update" | "delete" | "resolve";
export type CollaborationScope =
  | { kind: "workspace" }
  | { kind: "project"; projectId: string };
export interface CollaborationOperation {
  operationId: string;
  scope: CollaborationScope;
  actorId: string;
  deviceId: string;
  deviceSequence: number;
  baseRevision: RevisionVector;
  entityType: string;
  entityId: string;
  action: OperationAction;
  changes: Record<string, unknown>;
  createdAt: string;
}
```

競合型へ `conflictId`、field、候補操作、暫定値、解決世代を含め、スナップショット型へ `schemaVersion`、`syncGeneration`、`revision`、`appliedOperationIds`、`data` を含める。

- [ ] **Step 4: 比較・増分・包含を実装する**

全キーの和集合を0既定で比較し、全項目以上かつ1項目超過ならafter/before、全同値ならequal、それ以外はconcurrentを返す。`incrementRevision(vector, deviceId)` は入力を変更せず新しいオブジェクトを返す。

- [ ] **Step 5: テストとコミットを行う**

Run: `npm test && git diff --check`

```bash
git add lib/collaboration/types.ts lib/collaboration/revision.ts lib/collaboration/revision.test.ts
git commit -m "feat(sync): 操作型とベクタークロックを追加"
```

### Task 2: 項目単位マージと競合を実装する

**Files:**
- Create: `lib/collaboration/merge.ts`
- Create: `lib/collaboration/merge.test.ts`

- [ ] **Step 1: マージ規則の失敗テストを書く**

別タスク、同一タスク別項目、同一項目同時更新、コメント追記、集合add/remove、削除後の遅延更新、重複operationId、同時競合解決を個別テストにする。

```ts
test("同じ項目の同時更新は両候補を保持する", () => {
  const result = applyOperations(baseState, [operationA, operationB]);
  assert.equal(result.conflicts.length, 1);
  assert.deepEqual(result.conflicts[0].operationIds.sort(), ["op-a", "op-b"]);
});
```

- [ ] **Step 2: 失敗を確認する**

Run: `npx tsx --test --test-name-pattern="同じ項目|削除後|重複" lib/collaboration/merge.test.ts`

Expected: `applyOperations` 未定義でFAIL。

- [ ] **Step 3: 決定的な操作適用を実装する**

```ts
export interface MergeResult<T> {
  data: T;
  revision: RevisionVector;
  appliedOperationIds: Set<string>;
  conflicts: FieldConflict[];
}
```

操作は `deviceSequence` と `operationId` の決定順で走査するが、同一項目は `baseRevision` を比較して因果関係を判断する。concurrentだけ競合候補を保持し、暫定値は解決世代、操作ID昇順の決定規則で全端末同一にする。deleteはtombstoneを作り、古い世代のupdateを拒否する。

- [ ] **Step 4: 配列全量置換を禁止する**

`predecessors` 等は `{ add: string[]; remove: string[] }` のみ受け付ける型ガードを追加し、同じIDがadd/remove双方にある場合は因果的に後の操作を採用する。コメント・日報はID重複を除いて追記する。

- [ ] **Step 5: テストとコミットを行う**

Run: `npm test && npm run lint && git diff --check`

```bash
git add lib/collaboration/merge.ts lib/collaboration/merge.test.ts
git commit -m "feat(sync): 項目単位マージと競合判定を追加"
```

### Task 3: スナップショット選択とGCを実装する

**Files:**
- Create: `lib/collaboration/snapshots.ts`
- Create: `lib/collaboration/snapshots.test.ts`

- [ ] **Step 1: 候補選択の失敗テストを書く**

正常/破損、schema不一致、project不一致、包含、部分包含、同値、3候補以上、snapshotIdタイブレークを表形式テストにする。

```ts
test("部分包含候補を決定規則で選ぶ", () => {
  const selected = selectSnapshot([snapshotA, snapshotB, snapshotC], "p1", 2);
  assert.equal(selected?.snapshotId, "snapshot-a");
});
```

- [ ] **Step 2: 採用規則を実装する**

候補を検証後、他候補に完全包含されるものを除外し、残りを適用済み操作数降順、作成論理リビジョン降順、snapshotId昇順で並べる。入力配列を変更しない。

- [ ] **Step 3: GC条件の失敗テストを書く**

90日未満、後続snapshot不足、outboxあり、workspace snapshot未反映、project tombstone参照中の各ケースはfalse、全条件成立だけtrueとする。

- [ ] **Step 4: GC判定を実装する**

```ts
export const canCollectProjectLog = (input: ProjectGcContext): boolean =>
  input.includedByVerifiedSnapshot &&
  input.reproducedByNewerSnapshot &&
  input.ageDays >= 90 &&
  !input.hasLocalPendingOutbox;
```

workspace用は `workspaceMetaIncluded`、`globalUsersIncluded`、削除対象projectのログGC完了を追加条件にする。

- [ ] **Step 5: テストとコミットを行う**

Run: `npm test && git diff --check`

```bash
git add lib/collaboration/snapshots.ts lib/collaboration/snapshots.test.ts
git commit -m "feat(sync): スナップショット選択とGC判定を追加"
```

### Task 4: outboxと複数タブ排他を実装する

**Files:**
- Create: `lib/collaboration/outbox.ts`
- Create: `lib/collaboration/outbox.test.ts`
- Create: `lib/collaboration/locks.ts`
- Create: `lib/collaboration/locks.test.ts`

- [ ] **Step 1: クラッシュ境界の失敗テストを書く**

Fake IndexedDBとFake shared logを使い、(a) outbox保存後・ログ前の再起動、(b) ログ後・送信済み更新前の再起動を再現する。前者は再送、後者は再送されてもoperationIdが1回だけ適用されることを検証する。

- [ ] **Step 2: outboxポートとIndexedDB実装を追加する**

```ts
export interface OperationOutbox {
  enqueue(operation: CollaborationOperation): Promise<void>;
  listPending(scope: CollaborationScope): Promise<CollaborationOperation[]>;
  markSent(operationId: string): Promise<void>;
  discardGeneration(scope: CollaborationScope, generation: number): Promise<number>;
}
```

DB `ccpm-collaboration`、store `outbox`、keyPath `operationId`、index `scopeKey` と `status` を使用する。`scopeKey` はworkspaceなら `workspace`、projectなら `project:<projectId>` とする。enqueueは冪等にputし、workspace操作とproject操作を別々にflushできるようにする。

- [ ] **Step 3: タイムアウト付き排他の失敗テストを書く**

1タブがロック保持中に2タブ目が待機し、既定2秒でAbort、指数バックオフ後に再試行することをFake LockManagerで検証する。

- [ ] **Step 4: Web Locksラッパーを実装する**

```ts
export async function withDeviceLock<T>(
  name: string,
  work: () => Promise<T>,
  timeoutMs = 2000,
): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await navigator.locks.request(name, { mode: "exclusive", signal: controller.signal }, work);
  } finally {
    clearTimeout(timer);
  }
}
```

UIスレッドは待機させず、AbortErrorを同期状態へ返して再試行キューに積む。

- [ ] **Step 5: テストとコミットを行う**

Run: `npm test && npm run lint && git diff --check`

```bash
git add lib/collaboration/outbox.ts lib/collaboration/outbox.test.ts lib/collaboration/locks.ts lib/collaboration/locks.test.ts
git commit -m "feat(sync): 未送信キューと端末内排他を追加"
```

### Task 5: 共同編集ファイルアダプターを実装する

**Files:**
- Create: `lib/collaboration/file-layout.ts`
- Create: `lib/collaboration/file-layout.test.ts`
- Create: `lib/storage/collaborative-types.ts`
- Create: `lib/storage/collaborative-file-adapter.ts`
- Create: `lib/storage/collaborative-file-adapter.test.ts`
- Modify: `lib/storage/index.ts`

- [ ] **Step 1: ファイル名とセグメント規則をテストする**

```ts
assert.equal(projectHeadPath("p1", "d1"), "changes/project_p1/d1_head.json");
assert.equal(projectSegmentPath("p1", "d1", 3), "changes/project_p1/d1_000003.json");
```

不正なIDの `/`、`..`、制御文字を拒否する。

- [ ] **Step 2: 共同編集契約を定義する**

```ts
export interface CollaborativePersistenceAdapter extends PersistenceAdapter {
  readonly supportsCollaboration: true;
  listHeads(scope: CollaborationScope): Promise<DeviceHead[]>;
  readOperations(scope: CollaborationScope, from: RevisionVector): Promise<CollaborationOperation[]>;
  appendOperations(scope: CollaborationScope, operations: CollaborationOperation[]): Promise<DeviceHead>;
  listSnapshots(projectId: string): Promise<ProjectSnapshot[]>;
  writeSnapshot(snapshot: ProjectSnapshot): Promise<void>;
}
```

- [ ] **Step 3: Fake DirectoryHandleで失敗テストを書く**

端末別書き込み、100操作/256KB切替、最初の操作→再読込→head更新、空セグメント無視、破損隔離、同時snapshotの別名保存を検証する。

- [ ] **Step 4: File System Access API実装を追加する**

`CollaborativeFileStorageAdapter` クラスとして実装する。アダプターはJSON I/Oとファイル列挙だけを担当し、マージしない。書き込みは `withDeviceLock` 内で行い、旧セグメント確定後は追記しない。headの `deviceSequence` が減少する書き込みを拒否する。

- [ ] **Step 5: capability判定を追加する**

```ts
export const isCollaborativeAdapter = (
  adapter: PersistenceAdapter,
): adapter is CollaborativePersistenceAdapter =>
  "supportsCollaboration" in adapter && adapter.supportsCollaboration === true;
```

機能フラグが無効な間は既存 `FileStorageAdapter` を使用し、新アダプターへ切り替えない。

- [ ] **Step 6: テストとコミットを行う**

Run: `npm test && npm run lint && npm run build && git diff --check`

```bash
git add lib/collaboration/file-layout.ts lib/collaboration/file-layout.test.ts lib/storage/collaborative-types.ts lib/storage/collaborative-file-adapter.ts lib/storage/collaborative-file-adapter.test.ts lib/storage/index.ts
git commit -m "feat(storage): 端末別変更ログアダプターを追加"
```

### Task 6: Sync Engine完了ゲート

- [ ] **Step 1: 全検証を実行する**

Run: `npm test && npm run lint && npm run build && git diff --check`

Expected: 全成功。既存保存経路の挙動は変わらない。

- [ ] **Step 2: テスト一覧を確認する**

Run: `npx tsx --test --test-reporter=spec $(find lib -name '*.test.ts' -type f)`

Expected: 因果順序、競合、tombstone、snapshot選択、GC、2つのクラッシュ境界、ロックタイムアウト、セグメント復旧が個別テスト名で表示される。

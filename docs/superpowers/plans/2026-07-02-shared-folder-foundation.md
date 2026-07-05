# Shared Folder Collaboration Foundation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 共同編集導入前に、保存payload、利用者識別、個人表示設定、保存先復元を安全に整備する。

**Architecture:** プロジェクトpayload生成とブラウザ個人設定を `lib/store.ts` から分離する。利用者は `GlobalUser.id`、担当者は `Resource.id` のまま維持し、`Resource.globalUserId` で対応付ける。ファイルハンドルはIndexedDBへ保存するが、共有ファイル形式はこの計画では変更しない。

**Tech Stack:** TypeScript、Zustand、React 18、Next.js 14、Node Test Runner、tsx、IndexedDB、File System Access API

---

## ファイル構成

- Create: `lib/projectPayload.ts` — 保存payloadの型と生成
- Create: `lib/projectPayload.test.ts` — 保存項目の回帰テスト
- Create: `lib/preferences.ts` — 個人表示設定、利用者・保存先・端末IDのブラウザ保存
- Create: `lib/preferences.test.ts` — キー分離と移行テスト
- Create: `lib/storage/handle-store.ts` — IndexedDBのディレクトリハンドル保存
- Create: `lib/storage/handle-store.test.ts` — IndexedDB境界のテスト
- Modify: `lib/store.ts` — payload生成、利用者対応、個人設定の接続
- Modify: `lib/storage/file-adapter.ts` — 保存済みハンドルからの再接続
- Modify: `components/ResourceView.tsx` — GlobalUserとResourceのID対応
- Modify: `components/TimesheetView.tsx` — GlobalUserからResourceを解決
- Modify: `app/page.tsx` — GlobalUser選択と保存先復元状態
- Modify: `package.json`, `package-lock.json` — TypeScriptテスト実行基盤

### Task 1: TypeScriptテスト基盤を追加する

**Files:**
- Modify: `package.json`
- Modify: `package-lock.json`

- [ ] **Step 1: tsxを開発依存へ追加する**

Run: `npm install --save-dev tsx`

Expected: `package.json` と `package-lock.json` に `tsx` が追加される。

- [ ] **Step 2: テストスクリプトを追加する**

```json
{
  "scripts": {
    "test": "tsx --test $(find lib -name '*.test.ts' -type f)"
  }
}
```

- [ ] **Step 3: 既存テストを実行する**

Run: `npm test`

Expected: `lib/dailyScrumSync.test.ts` の全テストが成功する。失敗する場合は基盤追加と既存テストのどちらが原因かを分離する。

- [ ] **Step 4: コミットする**

```bash
git add package.json package-lock.json
git commit -m "test: TypeScriptテスト実行基盤を追加"
```

### Task 2: 保存payloadとworkingHoursPerDayを固定する

**Files:**
- Create: `lib/projectPayload.ts`
- Create: `lib/projectPayload.test.ts`
- Modify: `lib/store.ts:1525-1585`

- [ ] **Step 1: 保存項目の失敗テストを書く**

```ts
import assert from "node:assert/strict";
import test from "node:test";
import { buildProjectPayload } from "./projectPayload";

test("workingHoursPerDayを含む共有payloadを生成する", () => {
  const payload = buildProjectPayload({
    tasks: [], resources: [], dailyLogs: [], taskStatusLogs: [],
    dailyScrumRecords: {}, feverHistory: [],
    feverZones: { startRed: 10, startYellow: 5, endRed: 80, endYellow: 60 },
    bufferConfig: { type: "ratio", ratio: 50, hours: 80, endDate: null, feedingBufferRatio: 50, feedingBufferMode: "task" },
    projectStartDate: new Date("2026-07-02T00:00:00.000Z"),
    workingHoursPerDay: 7,
    ganttSettings: { viewMode: "wbs", columns: [], collapsedTasks: [], selectedResources: [] },
  });
  assert.equal(payload.workingHoursPerDay, 7);
  assert.equal(payload.projectStartDate, "2026-07-02T00:00:00.000Z");
});
```

- [ ] **Step 2: 失敗を確認する**

Run: `npx tsx --test --test-name-pattern="workingHoursPerDay" lib/projectPayload.test.ts`

Expected: `projectPayload` が存在せずFAIL。

- [ ] **Step 3: 型付きpayload生成関数を実装する**

`ProjectPayloadInput` は `State` から必要項目だけを `Pick` し、戻り値では `projectStartDate` をISO文字列にする。`buildProjectPayload(input)` は `tasks`、`resources`、各ログ、フィーバー設定、バッファ設定、`projectStartDate`、`workingHoursPerDay`、移行期間中の `ganttSettings` を返す。

```ts
export const buildProjectPayload = (input: ProjectPayloadInput) => ({
  tasks: input.tasks,
  resources: input.resources,
  dailyLogs: input.dailyLogs,
  taskStatusLogs: input.taskStatusLogs,
  dailyScrumRecords: input.dailyScrumRecords,
  feverHistory: input.feverHistory,
  feverZones: input.feverZones,
  bufferConfig: input.bufferConfig,
  projectStartDate: input.projectStartDate.toISOString(),
  workingHoursPerDay: input.workingHoursPerDay,
  ganttSettings: input.ganttSettings,
});
```

- [ ] **Step 4: storeのsaveDataを生成関数へ切り替える**

`saveData()` の分割代入へ `workingHoursPerDay` を追加し、手書きpayloadを `buildProjectPayload(...)` に置き換える。履歴生成と `saveProject()` の呼び出し順は変えない。

- [ ] **Step 5: テストと静的検査を実行する**

Run: `npm test && npm run lint && npm run build && git diff --check`

Expected: 全コマンド成功。

- [ ] **Step 6: コミットする**

```bash
git add lib/projectPayload.ts lib/projectPayload.test.ts lib/store.ts
git commit -m "fix(storage): 作業時間設定を保存payloadへ追加"
```

### Task 3: 個人表示設定をブラウザ保存する

**Files:**
- Create: `lib/preferences.ts`
- Create: `lib/preferences.test.ts`
- Modify: `lib/store.ts:112-168,540-579,2441-2447`

- [ ] **Step 1: 利用者・プロジェクト分離の失敗テストを書く**

```ts
test("利用者とプロジェクトごとに表示設定キーを分ける", () => {
  assert.equal(preferenceKey("u1", "p1"), "ccpm_preferences_u1_p1");
  assert.notEqual(preferenceKey("u1", "p1"), preferenceKey("u2", "p1"));
});

test("壊れたJSONは既定値へ戻す", () => {
  const storage = new MemoryStorage({ ccpm_preferences_u1_p1: "{" });
  assert.deepEqual(loadPreferences(storage, "u1", "p1"), defaultPreferences);
});

test("deviceIdを一度だけ生成して端末へ保存する", () => {
  const storage = new MemoryStorage();
  const createId = () => "00000000-0000-4000-8000-000000000001";
  assert.equal(getOrCreateDeviceId(storage, createId), createId());
  assert.equal(getOrCreateDeviceId(storage, () => "別のID"), createId());
  assert.equal(storage.getItem("ccpm_device_id"), createId());
});
```

- [ ] **Step 2: 失敗を確認する**

Run: `npx tsx --test --test-name-pattern="表示設定|壊れたJSON|deviceId" lib/preferences.test.ts`

Expected: 対象関数が存在せずFAIL。

- [ ] **Step 3: 個人設定型と保存関数を実装する**

```ts
export interface UserPreferences {
  activeView: State["activeView"];
  ganttSettings: State["ganttSettings"];
  expandedTaskIds: string[];
}

export const preferenceKey = (userId: string, projectId: string) =>
  `ccpm_preferences_${userId}_${projectId}`;
```

`loadPreferences` は未知フィールドを無視し、`savePreferences` はJSON化する。Storageを引数で受け、Nodeテストでは `MemoryStorage` を使用できる形にする。

端末IDは利用者・プロジェクト別設定へ含めず、ブラウザ単位の固定キーで初期化する。

```ts
export const getOrCreateDeviceId = (
  storage: Storage,
  createId: () => string = uuidv4,
): string => {
  const existing = storage.getItem("ccpm_device_id");
  if (existing) return existing;
  const created = createId();
  storage.setItem("ccpm_device_id", created);
  return created;
};
```

ストア初期化時に一度呼び、共同編集operationとoutboxは必ずこのIDを使用する。localStorage消去後は新端末IDを生成し、古い同期世代のIDを復元しない。

- [ ] **Step 4: storeへ読込・保存アクションを追加する**

```ts
loadUserPreferences: () => void;
saveUserPreferences: (updates: Partial<UserPreferences>) => void;
```

プロジェクト切替と利用者切替の完了後に読込む。`setActiveView` と `setGanttSettings` は個人設定を保存する。フェーズ2では従来互換のため `ganttSettings` を共有payloadにも残す。`updateTask(id, { isExpanded })` は個人設定へも反映するが、共有taskの値もフェーズ5まで維持する。

- [ ] **Step 5: テストとビルドを実行する**

Run: `npm test && npm run lint && npm run build && git diff --check`

Expected: 全コマンド成功。

- [ ] **Step 6: コミットする**

```bash
git add lib/preferences.ts lib/preferences.test.ts lib/store.ts
git commit -m "feat(preferences): 表示設定を利用者別に保存"
```

### Task 4: GlobalUserとResourceを安定IDで対応付ける

**Files:**
- Modify: `lib/store.ts:51-57,105-110,138,559,772-791,2082-2111`
- Modify: `components/ResourceView.tsx:190-272`
- Modify: `components/TimesheetView.tsx:20-55,180-205`
- Modify: `app/page.tsx:35-37,177-188`
- Modify: `lib/preferences.test.ts`

- [ ] **Step 1: 利用者からリソースを解決する失敗テストを書く**

```ts
test("GlobalUser.idからプロジェクト内Resource.idを解決する", () => {
  const resources = [{ id: "r1", name: "山田", capacity: 8, globalUserId: "u1" }];
  assert.equal(resolveResourceId(resources, "u1"), "r1");
  assert.equal(resolveResourceId(resources, "u2"), null);
});
```

- [ ] **Step 2: Resource型と解決関数を追加する**

```ts
export interface Resource {
  id: string;
  globalUserId?: string;
  name: string;
  capacity: number;
  productivity?: number;
  role?: string;
}

export const resolveResourceId = (resources: Resource[], globalUserId: string) =>
  resources.find(resource => resource.globalUserId === globalUserId)?.id ?? null;
```

- [ ] **Step 3: リソース追加時にglobalUserIdを保存する**

ResourceViewの既存利用者選択値を名前から `GlobalUser.id` へ変更し、`addResource({ globalUserId, name, capacity })` を呼ぶ。同名比較による対応付けを削除する。既存データは同名候補が一意の場合だけ読込時に `globalUserId` を補完する。

- [ ] **Step 4: ヘッダーの利用者選択をglobalUsersへ切り替える**

`currentUser` を `currentUserId` に変更し、`ccpm_current_user_id` へ保存する。TimesheetViewは `resolveResourceId(resources, currentUserId)` を使って初期担当者を決め、担当者選択時は対応する `globalUserId` がある場合だけ現在利用者を更新する。

- [ ] **Step 5: テストとブラウザ確認を行う**

Run: `npm test && npm run lint && npm run build && git diff --check`

Browser: 利用者選択、プロジェクト切替、タイムシート担当者、再読込後の復元を確認する。

- [ ] **Step 6: コミットする**

```bash
git add lib/store.ts lib/preferences.test.ts components/ResourceView.tsx components/TimesheetView.tsx app/page.tsx
git commit -m "feat(users): 共通利用者とプロジェクト担当者を対応付け"
```

### Task 5: 保存先とディレクトリハンドルを復元する

**Files:**
- Create: `lib/storage/handle-store.ts`
- Create: `lib/storage/handle-store.test.ts`
- Modify: `lib/storage/file-adapter.ts:8-54`
- Modify: `lib/storage/index.ts:17-36`
- Modify: `lib/store.ts:578-625`
- Modify: `app/page.tsx:190-215`

- [ ] **Step 1: ハンドル保存境界の失敗テストを書く**

IndexedDB呼び出しは次のポート越しにテストする。

```ts
export interface DirectoryHandleStore {
  load(): Promise<FileSystemDirectoryHandle | null>;
  save(handle: FileSystemDirectoryHandle): Promise<void>;
  clear(): Promise<void>;
}
```

Fake実装で `save → load → clear` と例外時のnull復帰を検証する。

- [ ] **Step 2: IndexedDB実装を追加する**

DB名 `ccpm-storage`、object store `handles`、key `workspace-directory` を使う。`structuredClone` 可能な `FileSystemDirectoryHandle` を値として保存し、SSR時は何もしない。

- [ ] **Step 3: FileStorageAdapterへrestoreを追加する**

```ts
async restoreConnection(): Promise<boolean> {
  const handle = await this.handleStore.load();
  if (!handle) return false;
  const permission = await handle.queryPermission({ mode: "readwrite" });
  if (permission !== "granted") return false;
  this.dirHandle = handle;
  return true;
}
```

ユーザー操作が必要な `requestPermission` は自動起動せず、再接続ボタンから行う。新規選択成功時はhandleを保存する。

- [ ] **Step 4: 保存先選択を復元する**

`ccpm_storage_provider` が `file` なら起動時に `restoreConnection()` を試す。失敗時はローカルへ暗黙切替せず、`storageNeedsReconnect` を表示して共有データの編集を開始しない。

- [ ] **Step 5: テスト・ビルド・ブラウザ確認を行う**

Run: `npm test && npm run lint && npm run build && git diff --check`

Browser: フォルダ選択、再読込、自動復元、権限失効時の再接続表示、ブラウザ内部保存への明示切替を確認する。

- [ ] **Step 6: コミットする**

```bash
git add lib/storage/handle-store.ts lib/storage/handle-store.test.ts lib/storage/file-adapter.ts lib/storage/index.ts lib/store.ts app/page.tsx
git commit -m "feat(storage): 共有フォルダ接続をブラウザに保存"
```

### Task 6: Foundation完了ゲート

**Files:**
- Verify: all files changed in Tasks 1-5

- [ ] **Step 1: 全検証を実行する**

Run: `npm test && npm run lint && npm run build && git diff --check`

Expected: 全成功。

- [ ] **Step 2: 保存方式別の再読込を確認する**

ブラウザ内部保存と共有フォルダ保存で、`workingHoursPerDay`、利用者、表示設定、プロジェクト切替を変更して再読込し、値が維持されることを確認する。

- [ ] **Step 3: 一時プロセスと生成物を確認する**

Run: `git status --short`

Expected: 開発サーバーが停止し、意図したソース差分以外に生成物がない。レビュー文書はユーザー所有の未追跡ファイルとして変更・追加しない。

# デイリースクラム朝会カード Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** デイリースクラムを担当者別の朝会カードへ置き換え、昨日の実績、今日の宣言、更新漏れ、障害、勤務状態を同じ画面で確認できるようにする。

**Architecture:** 日付・抽出・正規化・警告を `lib` の純粋関数へ分離し、Zustandは永続データと保存状態だけを管理する。画面は担当者カード単位へ分割し、実績・進捗・残工数は既存の `dailyLogs` と `taskStatusLogs` を更新する。

**Tech Stack:** Next.js 14 App Router、React 18、TypeScript strict、Zustand、Tailwind CSS、Vitest、localStorage、File System Access API

---

## 実行前提

- 起点コミットは設計書を含む `75e49955` とする。
- 実装開始時に `using-git-worktrees` を使い、`codex/daily-scrum-meeting` ブランチの専用worktreeを作る。
- `main` では実装しない。各タスクのコミットは専用ブランチだけに作成する。
- 詳細仕様は `docs/superpowers/specs/2026-06-27-daily-scrum-meeting-design.md` を正とする。

## ファイル構成

**新規作成**

- `lib/date-utils.ts`: ローカル日付、営業日、前営業日の共通処理。
- `lib/date-utils.test.ts`: JST・負のUTCオフセット・祝日越えの単体テスト。
- `lib/daily-scrum.ts`: 朝会記録の正規化、昨日実績、候補、更新漏れ、警告、負荷計算。
- `lib/daily-scrum.test.ts`: 朝会ドメインロジックの単体テスト。
- `lib/store.test.ts`: 朝会状態の即時保存、失敗状態、再保存のテスト。
- `lib/storage/local-adapter.test.ts`: localStorageの保存・復元テスト。
- `lib/storage/file-adapter.test.ts`: ファイル保存と例外伝播テスト。
- `components/daily-scrum/DailyScrumHeader.tsx`: 日付移動、集計、非営業日警告。
- `components/daily-scrum/DailyScrumCard.tsx`: 担当者単位の朝会カード。
- `components/daily-scrum/TodayTaskPicker.tsx`: 候補および全未完了タスク検索。
- `components/daily-scrum/QuickUpdateForm.tsx`: 実績・進捗・残工数の補完入力。
- `components/daily-scrum/IssuesSection.tsx`: 自動警告と手動障害・相談。

**変更**

- `lib/storage/types.ts`: 永続化する朝会型を追加。
- `lib/storage/file-adapter.ts`: 書き込み失敗を呼び出し元へ伝播。
- `lib/store.ts`: 朝会状態、保存・復元、即時保存、タイムシート遷移。
- `components/DailyScrumView.tsx`: D&Dスイムレーンを朝会カードの組み立てへ置換。
- `components/TimesheetView.tsx`: ローカル日付と遷移ターゲットを反映。
- `components/ImportModal.tsx`: 置換インポート時に朝会記録を初期化。
- `package.json`、`package-lock.json`: Vitestとテストスクリプト。

### Task 1: worktree作成とテスト基盤

**Files:**
- Modify: `package.json`
- Modify: `package-lock.json`

- [ ] **Step 1: 専用worktreeを作る**

`using-git-worktrees` の手順で `75e49955` から `codex/daily-scrum-meeting` を作る。作成後に次を確認する。

```bash
git branch --show-current
git rev-parse HEAD
git status --short
```

Expected: ブランチが `codex/daily-scrum-meeting`、HEADが `75e49955`、作業ツリーが空。

- [ ] **Step 2: 現状の検査を実行する**

```bash
npm ci
npm run lint
npm run build
git diff --check
```

Expected: すべてexit 0。失敗時は実装前の既存失敗として記録する。

- [ ] **Step 3: Vitestを導入する**

```bash
npm install --save-dev vitest
npm pkg set scripts.test="vitest run" scripts.test:watch="vitest"
```

`package.json` のスクリプトは次になる。

```json
{
  "test": "vitest run",
  "test:watch": "vitest"
}
```

- [ ] **Step 4: 空のテスト実行を確認する**

```bash
npm test -- --passWithNoTests
```

Expected: exit 0。

- [ ] **Step 5: コミットする**

```bash
git add package.json package-lock.json
git commit -m "test: Vitestの実行基盤を追加"
```

### Task 2: ローカル日付と営業日ユーティリティ

**Files:**
- Create: `lib/date-utils.ts`
- Create: `lib/date-utils.test.ts`
- Modify: `lib/store.ts`

- [ ] **Step 1: 失敗する日付テストを書く**

```ts
import { describe, expect, it } from "vitest";
import { formatLocalDate, getPreviousWorkingDate, parseLocalDate } from "./date-utils";

describe("date-utils", () => {
  it("ローカル日付をUTC変換せずYYYY-MM-DDへする", () => {
    expect(formatLocalDate(new Date(2026, 5, 27, 0, 30))).toBe("2026-06-27");
  });

  it("月曜の前営業日を金曜にする", () => {
    expect(getPreviousWorkingDate("2026-06-29")).toBe("2026-06-26");
  });

  it("文字列をローカル時刻のDateへ戻す", () => {
    const value = parseLocalDate("2026-06-27");
    expect([value.getFullYear(), value.getMonth(), value.getDate()]).toEqual([2026, 5, 27]);
  });
});
```

- [ ] **Step 2: テストが失敗することを確認する**

```bash
npx vitest run lib/date-utils.test.ts
```

Expected: `@/lib/date-utils` が存在せずFAIL。

- [ ] **Step 3: 最小実装を追加する**

```ts
import * as JapaneseHolidays from "japanese-holidays";

export const formatLocalDate = (date: Date): string =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

export const parseLocalDate = (value: string): Date => {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(year, month - 1, day);
};

export const isWorkingDay = (date: Date): boolean =>
  Number.isNaN(date.getTime()) ||
  (date.getDay() !== 0 && date.getDay() !== 6 && !JapaneseHolidays.isHoliday(date));

export const getPreviousWorkingDate = (value: string): string => {
  const date = parseLocalDate(value);
  do date.setDate(date.getDate() - 1); while (!isWorkingDay(date));
  return formatLocalDate(date);
};
```

`lib/store.ts` はこの `isWorkingDay` をimportして再exportし、既存利用者のimport契約を維持する。

- [ ] **Step 4: 両タイムゾーンで通す**

```bash
TZ=Asia/Tokyo npx vitest run lib/date-utils.test.ts
TZ=America/Los_Angeles npx vitest run lib/date-utils.test.ts
```

Expected: 各3 tests PASS。

- [ ] **Step 5: コミットする**

```bash
git add lib/date-utils.ts lib/date-utils.test.ts lib/store.ts
git commit -m "feat(date): ローカル営業日ユーティリティを追加"
```

### Task 3: 朝会型、正規化、抽出ロジック

**Files:**
- Modify: `lib/storage/types.ts`
- Create: `lib/daily-scrum.ts`
- Create: `lib/daily-scrum.test.ts`

- [ ] **Step 1: 永続化型を定義する**

```ts
export type Attendance = "present" | "am_off" | "pm_off" | "absent";

export interface DailyScrumBlocker {
  id: string;
  taskId?: string;
  text: string;
  resolved: boolean;
}

export interface DailyScrumRecord {
  date: string;
  resourceId: string;
  todayTaskIds: string[];
  blockers: DailyScrumBlocker[];
  attendance: Attendance;
  absenceNote?: string;
}
```

- [ ] **Step 2: 失敗する正規化・抽出テストを書く**

`lib/daily-scrum.test.ts` に次のケースを具体的なTask/Log fixtureで作る。

```ts
expect(normalizeDailyScrumRecords([{ date: "2026-06-27", resourceId: "r1", todayTaskIds: ["t1", "t1"], blockers: [], attendance: "unknown" }])).toEqual([
  { date: "2026-06-27", resourceId: "r1", todayTaskIds: ["t1"], blockers: [], attendance: "present" },
]);
expect(calculateAvailableHours("am_off", 8)).toBe(4);
expect(classifyTodayTask("r1", undefined, new Map())).toBe("unassigned");
```

別テストで以下を固定する。

- 実績と状態差分をタスクID単位で1行へ統合。
- 直前状態ログがなければ `differenceKnown: false`。
- 更新漏れから終日休を除外、半休は除外しない。
- 候補順位は期限超過、開始遅延、進行中、クリティカル、期間内。
- 未割当、共同作業、代理対応を分類。
- 半休の残工数合計が半日容量を超えると負荷超過。
- 削除済み参照と担当不明の履歴を捨てない。

- [ ] **Step 3: 対象テストの失敗を確認する**

```bash
npx vitest run lib/daily-scrum.test.ts
```

Expected: 関数未定義でFAIL。

- [ ] **Step 4: 純粋関数を実装する**

`lib/daily-scrum.ts` はUIとZustandをimportせず、次をexportする。

共有データ型は循環実行時依存を避けるため、`import type { Task, DailyLog, TaskStatusLog } from "@/lib/store"` で参照する。

```ts
export interface DailyScrumSource {
  tasks: Task[];
  dailyLogs: DailyLog[];
  taskStatusLogs: TaskStatusLog[];
  records: DailyScrumRecord[];
  selectedDate: string;
  previousWorkingDate: string;
  resourceId: string;
  workingHoursPerDay: number;
}

export interface YesterdayWork {
  taskId: string;
  hours: number;
  progressBefore?: number;
  progressAfter?: number;
  remainingBefore?: number;
  remainingAfter?: number;
  differenceKnown: boolean;
  deleted: boolean;
}

export interface MissingUpdate { task: Task; date: string; }
export interface RankedTask { task: Task; priority: number; reasons: string[]; }
export interface ScrumWarning { type: "overdue" | "blocked" | "critical" | "remaining-increase" | "overload"; taskId?: string; message: string; }
export type TaskOwnershipLabel = "assigned" | "unassigned" | "shared" | "proxy";

export function normalizeDailyScrumRecords(input: unknown): DailyScrumRecord[];
export function extractYesterdayWork(source: DailyScrumSource): YesterdayWork[];
export function extractMissingUpdates(source: DailyScrumSource): MissingUpdate[];
export function rankTodayCandidates(source: DailyScrumSource): RankedTask[];
export function classifyTodayTask(ownerId: string, officialOwnerId: string | undefined, attendanceByResource: Map<string, Attendance>): TaskOwnershipLabel;
export function extractAutomaticWarnings(source: DailyScrumSource): ScrumWarning[];
export function extractHandoverCandidates(source: DailyScrumSource): Task[];
export function calculateAvailableHours(attendance: Attendance, workingHoursPerDay: number): number;
export function calculatePlannedLoad(tasks: Task[]): number;
```

計画日は開始を `manualStartDate ?? earlyStart ?? startDate`、終了を `manualEndDate ?? earlyFinish ?? endDate` の順で選ぶ。バッファ、完了済み、親タスクは実行対象から除外する。

- [ ] **Step 5: テストを通す**

```bash
npx vitest run lib/daily-scrum.test.ts
npm test
```

Expected: 全テストPASS。

- [ ] **Step 6: コミットする**

```bash
git add lib/storage/types.ts lib/daily-scrum.ts lib/daily-scrum.test.ts
git commit -m "feat(scrum): 朝会記録と抽出ロジックを追加"
```

### Task 4: Zustand状態と保存・復元

**Files:**
- Modify: `lib/store.ts`
- Modify: `components/ImportModal.tsx`
- Test: `lib/daily-scrum.test.ts`
- Create: `lib/store.test.ts`

- [ ] **Step 1: ストア契約を追加する**

```ts
type SaveStatus = "idle" | "pending" | "saving" | "saved" | "error";
interface TimesheetTarget { requestId: string; date: string; resourceId: string; taskId: string; }

dailyScrumRecords: DailyScrumRecord[];
saveStatus: SaveStatus;
saveError: string | null;
timesheetTarget: TimesheetTarget | null;
saveDailyScrumRecord: (record: DailyScrumRecord) => Promise<void>;
applyDailyScrumCorrection: (input: { taskId: string; resourceId: string; date: string; hours: number; progress: number; remainingDuration: number }) => Promise<void>;
retrySave: () => Promise<void>;
openTimesheet: (target: Omit<TimesheetTarget, "requestId">) => void;
clearTimesheetTarget: () => void;
```

- [ ] **Step 2: 保存payloadの失敗テストを書く**

`lib/store.test.ts` で現在のアダプターをspyし、reject時にレコードが画面状態へ残り、バージョンを増やさず、エラー状態になることを固定する。

```ts
const adapter = storageManager.getAdapter();
vi.spyOn(adapter, "saveProject").mockRejectedValueOnce(new Error("disk full"));
const record: DailyScrumRecord = {
  date: "2026-06-27",
  resourceId: "r1",
  todayTaskIds: ["t1"],
  blockers: [],
  attendance: "present",
};
useStore.setState({
  currentProjectId: "p1",
  currentProjectName: "Project",
  dailyScrumRecords: [],
  versions: [],
});

await expect(useStore.getState().saveDailyScrumRecord(record)).rejects.toThrow("disk full");
expect(useStore.getState().dailyScrumRecords).toContainEqual(record);
expect(useStore.getState().versions).toHaveLength(0);
expect(useStore.getState().saveStatus).toBe("error");
```

- [ ] **Step 3: 読込・保存の全経路へ追加する**

次の各箇所で `dailyScrumRecords` を扱う。

```ts
dailyScrumRecords: normalizeDailyScrumRecords(data.dailyScrumRecords),
```

- 初期状態と `createProject`: `[]`。
- `switchProject`、`restoreVersion`: 正規化して読込。
- `loadSampleData`: `[]`。
- `saveData` payloadとバージョン: 現在値を含める。
- `generateDiffMessage`: 朝会記録差分を「朝会記録更新」とする。
- `ImportModal` の置換データ: `dailyScrumRecords: []`。

- [ ] **Step 4: 即時保存と再保存を実装する**

通常操作の500msデバウンスは維持する。朝会の明示更新は共通の `saveDataNow(): Promise<void>` をawaitし、成功時だけ `saved`、失敗時は入力を戻さず `error` とエラー文を保持する。

- [ ] **Step 5: 検証してコミットする**

```bash
npm test
npm run lint
npm run build
git diff --check
git add lib/store.ts lib/store.test.ts components/ImportModal.tsx lib/daily-scrum.test.ts
git commit -m "feat(scrum): 朝会記録の保存と復元を追加"
```

### Task 5: ストレージの往復と失敗伝播

**Files:**
- Create: `lib/storage/local-adapter.test.ts`
- Create: `lib/storage/file-adapter.test.ts`
- Modify: `lib/storage/file-adapter.ts`

- [ ] **Step 1: localStorage往復テストを書く**

メモリ製 `localStorage` を設定し、`dailyScrumRecords` を含むpayloadを `saveProject` → `loadProject` して同値になることを確認する。

- [ ] **Step 2: file adapter失敗テストを書く**

`createWritable()`、`write()`、`close()` の各rejectを作り、`saveProject()` が同じエラーでrejectすることを確認する。

```ts
const adapter = new FileStorageAdapter();
const payload = { dailyScrumRecords: [{ date: "2026-06-27", resourceId: "r1", todayTaskIds: [], blockers: [], attendance: "present" }] };
const write = vi.fn().mockRejectedValue(new Error("write failed"));
const fakeDirectoryHandle = {
  getFileHandle: vi.fn().mockResolvedValue({
    createWritable: vi.fn().mockResolvedValue({ write, close: vi.fn() }),
  }),
};
Object.defineProperty(adapter, "dirHandle", { value: fakeDirectoryHandle });
vi.spyOn(adapter, "listProjects").mockResolvedValue([{ id: "p1", name: "Project" }]);
await expect(adapter.saveProject("p1", "Project", payload)).rejects.toThrow("write failed");
```

- [ ] **Step 3: 失敗を確認する**

```bash
npx vitest run lib/storage/local-adapter.test.ts lib/storage/file-adapter.test.ts
```

Expected: file adapterが例外を握りつぶすためFAIL。

- [ ] **Step 4: file adapterから再throwする**

```ts
} catch (error) {
  console.error(`Failed to save project ${id}`, error);
  throw error;
}
```

`saveWorkspaceMeta` と `saveProject` の両方で失敗を呼び出し元へ返す。

- [ ] **Step 5: 通してコミットする**

```bash
npx vitest run lib/storage/local-adapter.test.ts lib/storage/file-adapter.test.ts
git add lib/storage/file-adapter.ts lib/storage/local-adapter.test.ts lib/storage/file-adapter.test.ts
git commit -m "fix(storage): ファイル保存失敗を呼び出し元へ伝播"
```

### Task 6: 朝会カードの基本画面

**Files:**
- Create: `components/daily-scrum/DailyScrumHeader.tsx`
- Create: `components/daily-scrum/DailyScrumCard.tsx`
- Modify: `components/DailyScrumView.tsx`

- [ ] **Step 1: `DailyScrumHeader` を作る**

propsを次に固定する。

```ts
interface DailyScrumHeaderProps {
  selectedDate: string;
  missingCount: number;
  blockerCount: number;
  isNonWorkingDay: boolean;
  onDateChange: (date: string) => void;
}
```

前日・翌日は `parseLocalDate` と `formatLocalDate` で暦日移動し、UTC変換しない。

- [ ] **Step 2: `DailyScrumCard` の骨格を作る**

担当者名、役割、勤務状態、昨日、今日、更新漏れ、障害の領域をこの順に描画する。勤務状態変更はレコードをコピーして `saveDailyScrumRecord` を呼ぶ。

- [ ] **Step 3: `DailyScrumView` を置換する**

D&D関連importと3ステータス列を削除し、選択日、前営業日、担当者別派生データだけを組み立てる。削除済み担当者レコードは通常カードへ出さず、担当不明履歴は画面末尾へ表示する。

- [ ] **Step 4: 静的検証してコミットする**

```bash
npm run lint
npm run build
git diff --check
git add components/DailyScrumView.tsx components/daily-scrum/DailyScrumHeader.tsx components/daily-scrum/DailyScrumCard.tsx
git commit -m "feat(scrum): 担当者別の朝会カード画面を追加"
```

### Task 7: 今日タスク、勤務状態、引き継ぎ

**Files:**
- Create: `components/daily-scrum/TodayTaskPicker.tsx`
- Modify: `components/daily-scrum/DailyScrumCard.tsx`
- Modify: `components/DailyScrumView.tsx`

- [ ] **Step 1: タスク選択UIを作る**

```ts
interface TodayTaskPickerProps {
  candidates: RankedTask[];
  allSelectableTasks: Task[];
  selectedTaskIds: string[];
  disabled: boolean;
  onChange: (taskIds: string[]) => Promise<void>;
}
```

候補を順位順に表示し、「ほかのタスクを追加」では名前検索する。完了、バッファ、親タスクは検索対象外。終日休では追加を無効化するが既存IDを暗黙削除しない。

- [ ] **Step 2: 共同・代理・未割当を表示する**

`classifyTodayTask` の結果を「共同作業」「代理対応」「担当未設定」のバッジへ対応させる。正式な `resourceId` は変更しない。

- [ ] **Step 3: 半休と引き継ぎを表示する**

午前休・午後休は容量を半分、終日休は0とする。確定タスクの残工数合計が容量を超えたら「負荷超過」。終日休の重要タスクは「引き継ぎ要確認」へ表示する。

- [ ] **Step 4: 検証してコミットする**

```bash
npm test
npm run lint
npm run build
git add components/daily-scrum/TodayTaskPicker.tsx components/daily-scrum/DailyScrumCard.tsx components/DailyScrumView.tsx
git commit -m "feat(scrum): 今日タスクと休暇時の引き継ぎを追加"
```

### Task 8: 昨日実績、更新漏れ、簡易更新

**Files:**
- Create: `components/daily-scrum/QuickUpdateForm.tsx`
- Modify: `components/daily-scrum/DailyScrumCard.tsx`
- Modify: `lib/store.ts`

- [ ] **Step 1: 昨日実績と更新漏れを表示する**

`extractYesterdayWork` と `extractMissingUpdates` の結果を表示する。差分が算出できない状態ログは「記録あり・差分不明」、削除済みタスクは「削除済みタスク」とする。

- [ ] **Step 2: 簡易更新フォームを作る**

```ts
interface QuickUpdateFormProps {
  taskId: string;
  resourceId: string;
  date: string;
  initialProgress: number;
  initialRemainingDuration: number;
  onSave: (value: { hours: number; progress: number; remainingDuration: number }) => Promise<void>;
}
```

hoursとremainingDurationは0以上、progressは0〜100に検証する。保存中は二重送信を止め、失敗時も入力値を保持して「再保存」を出す。

- [ ] **Step 3: 既存ログへ反映する**

`applyDailyScrumCorrection` は同日の実績を `updateDailyLog`、状態を `updateTaskStatusLog` へ反映し、共通即時保存をawaitする。朝会専用レコードへ実績を複製しない。

- [ ] **Step 4: 検証してコミットする**

```bash
npm test
npm run lint
npm run build
git add components/daily-scrum/QuickUpdateForm.tsx components/daily-scrum/DailyScrumCard.tsx lib/store.ts
git commit -m "feat(scrum): 更新漏れの簡易補完を追加"
```

### Task 9: 自動警告と手動障害・相談

**Files:**
- Create: `components/daily-scrum/IssuesSection.tsx`
- Modify: `components/daily-scrum/DailyScrumCard.tsx`

- [ ] **Step 1: 自動警告を表示する**

期限超過、先行タスク待ち、クリティカル、残工数増加、負荷超過を種類別バッジで表示する。自動警告には解決ボタンを付けず、原因解消時に消す。

- [ ] **Step 2: 手動障害を編集する**

```ts
interface IssuesSectionProps {
  warnings: ScrumWarning[];
  blockers: DailyScrumBlocker[];
  tasks: Task[];
  onChange: (blockers: DailyScrumBlocker[]) => Promise<void>;
}
```

空本文は保存せず、任意のtaskIdを関連付けられる。解決・再開・削除に対応し、削除済みtaskIdは「削除済みタスク」として個別除外できる。

- [ ] **Step 3: 検証してコミットする**

```bash
npm test
npm run lint
npm run build
git add components/daily-scrum/IssuesSection.tsx components/daily-scrum/DailyScrumCard.tsx
git commit -m "feat(scrum): 障害と要注意事項の管理を追加"
```

### Task 10: タイムシートへの対象付き遷移

**Files:**
- Modify: `lib/store.ts`
- Modify: `components/TimesheetView.tsx`
- Modify: `components/daily-scrum/QuickUpdateForm.tsx`

- [ ] **Step 1: 遷移ターゲットを設定する**

`openTimesheet({ date, resourceId, taskId })` はUUID付きターゲットを設定し、`activeView: "timesheet"` にする。`currentUser` は変更しない。

- [ ] **Step 2: Timesheetでターゲットを適用する**

`requestId` 変更時に対象日、担当者、`viewMode: "list"`、`selectedStatus: "all"` を設定する。対象行には `data-task-id` を付け、描画後に `scrollIntoView({ block: "center" })` して一時強調し、最後に `clearTimesheetTarget()` を呼ぶ。

- [ ] **Step 3: UTC依存の日付生成を置換する**

この導線が触れる `TimesheetView` の初期日、週日付、週移動を `formatLocalDate` / `parseLocalDate` へ置換し、`toISOString().split("T")[0]` を残さない。

- [ ] **Step 4: 検証してコミットする**

```bash
TZ=Asia/Tokyo npm test
TZ=America/Los_Angeles npm test
npm run lint
npm run build
git add lib/store.ts components/TimesheetView.tsx components/daily-scrum/QuickUpdateForm.tsx
git commit -m "feat(timesheet): 朝会から対象タスクへ遷移可能にする"
```

### Task 11: 保存互換と最終回帰確認

**Files:**
- Planned changes: none（検証で不具合が出た場合は原因を担当するTaskへ戻って修正する）

- [ ] **Step 1: 自動検証を実行する**

```bash
npm test
TZ=Asia/Tokyo npm test
TZ=America/Los_Angeles npm test
npm run lint
npm run build
git diff --check
```

Expected: すべてexit 0、Vitestは0 failures。

- [ ] **Step 2: localStorageをブラウザ確認する**

開発サーバーで通常、午前休、午後休、終日休を保存し、再読み込み後も勤務状態、今日タスク、障害コメントが維持されることを確認する。簡易更新がタイムシート、WBS、Gantt、かんばんに反映されることも確認する。

- [ ] **Step 3: ファイル保存を確認する**

ファイル方式へ切り替え、保存、再接続、再読み込みを確認する。書き込みを失敗させた場合に入力保持、未保存表示、再保存が機能することを確認する。

- [ ] **Step 4: 朝会固有操作を確認する**

- 候補外、未割当、別担当タスクを追加できる。
- 共同作業、代理対応、担当未設定が正しい。
- 終日休は追加不可で引き継ぎ候補が出る。
- 半休は容量半分で負荷超過が出る。
- 非営業日の警告と直前営業日の抽出が正しい。
- タイムシート遷移が対象日・担当者・タスクを選択する。

- [ ] **Step 5: プロセスと生成物を片付ける**

開発サーバーを停止し、`.next/`、ログ、一時ファイルがgit差分へ入っていないことを確認する。

```bash
git status --short
git diff --check
```

- [ ] **Step 6: 最終修正の扱いを確認する**

不具合があれば該当するTaskへ戻り、そのTaskに記載したテストを先に追加してから修正・コミットする。コミットメッセージは `fix(scrum): 朝会画面の回帰不具合を修正` とする。修正がなければ空コミットは作らない。

# CCPM 不具合修正依頼書

## 前提

- 対象リポジトリ: `/Users/hiro/Projects/CCPM`
- Next.js は最終的に最新バージョンへ移行する予定。
- ただし、最新化後に動作が安定しなかったため、現在は一旦 Next.js 14 系へ戻している。
- 今回の修正範囲は「Next.js 14 系でアプリ動作を安定させること」。
- Next.js 最新化、React 19 対応、ESLint 9 対応、Next 16 対応は今回の修正と混ぜず、別タスクに分離すること。

## 事前対応

まず依存状態を `package.json` / `package-lock.json` に揃える。

```bash
npm ci
npm ls next eslint eslint-config-next autoprefixer
npm run build
npm run lint
```

調査時点では、`package.json` は Next.js 14 系へ戻っていたが、`node_modules` に Next.js 16 系 / ESLint 9 系が残っていた。検証前に必ず依存を入れ直すこと。

## 優先度1: タスク削除でスケジュール全体がずれる

### 症状

タスク削除後、プロジェクト開始日ではなく今日基準でスケジュールが再計算される。

### 原因箇所

- `lib/store.ts`
- `deleteTask()` が `recalculateSchedule(new Date())` を呼んでいる。

### 対応方針

- `new Date()` ではなく `get().projectStartDate` を使って再計算する。
- 親タスク削除時に子タスクの `parentId` が孤児化しないよう、子タスクの扱いも整理する。

### 確認方法

- プロジェクト開始日を今日以外に設定する。
- タスク削除前後で `earlyStart` / `endDate` が不自然に今日基準へ移動しないことを確認する。
- 親子関係のあるタスクで親を削除し、子タスクの階層状態が壊れないことを確認する。

## 優先度2: 置換インポートで旧ログが残る

### 症状

「置換」インポート後も、旧タスクの実績ログ・進捗ログ・履歴が残り、集計やチャートに混ざる。

### 原因箇所

- `components/ImportModal.tsx`
- replace 処理が `tasks` と `resources` だけを差し替え、`dailyLogs` / `taskStatusLogs` / `feverHistory` などを消していない。

### 対応方針

- replace 時は案件全体の状態を初期化する。
- 少なくとも旧タスクに紐づく `dailyLogs` / `taskStatusLogs` / `feverHistory` / 必要に応じた `ganttSettings` をクリアまたは整合する。

### 確認方法

- 旧データに実績ログを入れる。
- 別データを replace インポートする。
- 旧ログや旧履歴が保存データ、ログ画面、集計画面に残らないことを確認する。

## 優先度3: Kanban / Gantt / WBS の状態変更が戻る

### 症状

UI で `status` や `progress` を変更しても、保存後・再描画後・再読み込み後に別の値へ戻ることがある。

### 原因箇所

- `lib/store.ts`
- `updateTask()` が UI から渡された値を受けた後、`computeTaskStatus()` で `dailyLogs` / `taskStatusLogs` 由来の値へ再導出している。

### 対応方針

- 「手動で状態を変える操作」と「実績ログから状態を再計算する操作」の責務を分ける。
- UI 操作で渡した `status` / `progress` / `remainingDuration` が同日の `taskStatusLogs` と整合して保存されるようにする。
- Kanban、Gantt、WBS、DailyScrum からの `updateTask()` 呼び出し結果が一貫するようにする。

### 確認方法

- Kanban 移動、Gantt 進捗変更、WBS 状態変更、DailyScrum のドラッグ操作を実施する。
- 直後の画面表示、保存データ、再読み込み後の `task.status` / `task.progress` / `taskStatusLogs` が一致することを確認する。

## 優先度4: 1日あたり作業時間の設定が保存されない

### 症状

1日あたり作業時間を変更しても、再読み込み後に既定値へ戻る。

### 原因箇所

- `lib/store.ts`
- `setWorkingHoursPerDay()` は保存を呼んでいるが、`saveData()` の payload に `workingHoursPerDay` が含まれていない。
- `fetchData()` 側の復元処理にも `workingHoursPerDay` がない。

### 対応方針

- `saveData()` に `workingHoursPerDay` を含める。
- `fetchData()` で保存済みの `workingHoursPerDay` を復元する。
- 値がない古い保存データでは既定値へフォールバックする。

### 確認方法

- 作業時間を 8 に変更する。
- 保存後にページを再読み込みする。
- 設定値とスケジュール計算が 8 のまま維持されることを確認する。

## 優先度5: 週間カレンダー投入が常に1時間になる

### 症状

週間カレンダーへタスクをドラッグすると、見積時間に関係なく実績が 1h で記録される。

### 原因箇所

- `components/WeeklyCalendarView.tsx`
- drop 側は `taskDuration` を読むが、drag 側が `taskId` しか `dataTransfer` にセットしていない。

### 対応方針

- drag 開始時に必要な duration を `dataTransfer` に入れる。
- または drop 側で `taskId` から対象タスクを引き、duration を取得する。

### 確認方法

- 見積 8h などのタスクを週間カレンダーへ投入する。
- 生成された `dailyLog.hours` が常に 1 ではなく、期待値になることを確認する。

## 優先度6: 日付がタイムゾーンで1日ずれる

### 症状

タイムシート初期日付、週表示、週送りなどで日付が前日または翌日にずれる可能性がある。

### 原因箇所

- `components/TimesheetView.tsx`
- その他、`toISOString().split("T")[0]` をローカル日付生成に使っている箇所。

### 対応方針

- ローカル日付用の共通関数を作り、`YYYY-MM-DD` 生成を統一する。
- UTC 変換に依存した `toISOString().split("T")[0]` をローカル日付用途から排除する。

### 確認方法

- `TZ=Asia/Tokyo` と負オフセット環境で確認する。
- 同じ日付が UI、保存データ、週表示で一致することを確認する。

## 優先度7: API が無検証で全データを上書きする

### 症状

`/api/data` に不完全な JSON を POST すると、保存データ全体が壊れる。

### 原因箇所

- `app/api/data/route.ts`
- `POST` が `req.json()` をそのまま `/tmp/local-data.json` に書いている。

### 対応方針

- 最低限のスキーマ検証を追加する。
- 全体上書き API として使うなら、必須フィールド・型・バージョンを検証する。
- 不正 payload は 400 を返して保存しない。

### 確認方法

- `{"tasks":[]}` のような不完全 payload を POST する。
- 400 で拒否され、既存データが壊れないことを確認する。

## 優先度8: React hooks の副作用配置が不適切

### 症状

編集中の値が戻る、不要な再描画、Strict Mode で不安定になる可能性がある。

### 原因箇所

- `components/StatusEntryView.tsx`
- `components/TimesheetView.tsx`
- `useMemo()` 内で `setState()` を呼んでいる。

### 対応方針

- 副作用は `useEffect()` に移す。
- `StatusEntryView` は編集中のローカル入力を不用意に上書きしないよう条件を設ける。

### 確認方法

- 進捗入力中に日付やログを変更する。
- 入力値が意図せずリセットされないことを確認する。
- React hooks 警告が出ないことを確認する。

## 優先度9: リソース変更後にスケジュール再計算されない

### 症状

リソースの capacity / productivity を変えても、タスク日程が即時反映されない。

### 原因箇所

- `lib/store.ts`
- `updateResource()` / `deleteResource()` が `recalculateSchedule()` を呼んでいない。

### 対応方針

- リソース追加・更新・削除後に `recalculateSchedule(get().projectStartDate)` を呼ぶ。
- 保存前に計算済み日程が最新になるようにする。

### 確認方法

- 担当者の productivity を変更する。
- 該当タスクの `earlyFinish` やガント表示が即時更新されることを確認する。

## 完了条件

- `npm ci` 後に依存が Next.js 14 系で揃っている。
- `npm run build` が通る。
- `npm run lint` の既存エラーが残る場合でも、今回修正範囲に関係する新規エラーがないことを確認する。
- 上記の各不具合について、手動確認または最小限のテストで再発しないことを確認する。

## 今回の範囲外

- Next.js 最新版への再移行。
- React 19 / Next.js 16 / ESLint 9 への追従。
- UI デザイン変更。
- 大規模リファクタ。
- Next.js パッチ更新を含むセキュリティ対応。ただし Next.js 14 系を使い続ける場合は、別タスクで 14 系最新パッチへの更新を検討すること。

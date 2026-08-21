# スケジュール計算の切り出し設計

対象: ロードマップ **C-2**（スケジュール計算の切り出しとテスト）

最終更新: 2026-08-21 / 状態: 設計案（未着手）

**G-6（クリティカルチェーンの特定）の前提**です。判定方法の置き換えと反復収束の導入を
テストなしで行うのは無理があるため、先にこちらを済ませます。

## 1. 現状

`lib/store.ts` は3,703行あり、CCPM計算とスケジューリングのテストは**ゼロ**です。
`lib/collaboration/` にはテストが手厚く用意されているのと対照的です。

### 良い知らせ — すでにほぼ純粋

調べたところ、中核の2つは**外部状態への依存が驚くほど少ない**です。

| アクション | 行数 | 参照している store の状態 |
|---|---|---|
| `recalculateSchedule` | 約440行 | `tasks` / `resources` / `workingHoursPerDay` / `bufferConfig` の4つだけ |
| `autoSchedule` | 約175行 | 上記に加え `projectStartDate`。ほかに `saveData` を1回呼ぶ |

つまり**入力を明示的に受け取る形へ書き換えるだけで純関数になります**。ロジックそのものを
組み替える必要はありません。これは「大規模リファクタリング」ではなく「引数の付け替え」に
近い作業です。

### 何が邪魔しているか

`autoSchedule` は内部で `set()` を呼び、その合間に `get().recalculateSchedule()` を
呼んでいます。これは計算の段階を順に進めるためであって、状態を共有する必要があるからでは
ありません。**ストアの中に書いたせいで、ストアを経由するしかなくなっている**だけです。

> **訂正（2026-08-21）**: 当初この節は「`set()` を9回呼ぶ」と書いていましたが、**誤りでした。**
> zustand の `set` は**2回**で、残る7回は `Map.set`（`inDegree.set` など）です。
> `set(` を文字列一致で数えたことによる誤りです。
>
> ただし**順序に意味がある点は変わりません**。前回結果を捨て、初回CPMで slack を求め、
> その slack を割り当ての優先順位に使う、という流れなので、入れ替えると結果が変わります。

### 日付ユーティリティ

`isWorkingDay` / `snapToWorkingDay` / `snapToWorkingDayBackward` / `addWorkingHoursMs` /
`subWorkingHoursMs` / `getWorkingHoursDiff`（`lib/store.ts:326-460`）はトップレベルの
export です。`japanese-holidays` への依存を持つのはこの一群だけです。

> **訂正（2026-08-21）**: 当初この節は「既に純粋」と書いていましたが、**誤りでした。**
> `addWorkingHoursMs` / `subWorkingHoursMs` / `getWorkingHoursDiff` の3つは、
> 稼働時間が引数で渡されなかった場合に `useStore.getState().workingHoursPerDay` へ
> 落ちる隠れたストア依存を持っています。そのまま移設すると
> `calendar.ts` → `store.ts` → `calendar.ts` の循環参照になります。
>
> 第1段では、既定値の供給元を差し替え可能にする形（`setWorkingHoursPerDayProvider`）で
> 依存を断ちました。呼び出し側の振る舞いは変えていません。配線は store.ts の読み込み時に
> 行われます。

## 2. 提案する構成

```
lib/scheduling/
  calendar.ts        稼働日・稼働時間の計算（store.ts:326-434 を移設）
  types.ts           ScheduleInput / ScheduleResult
  cpm.ts             前進計算・後退計算（recalculateSchedule の中核）
  levelResources.ts  資源均し（autoSchedule の while ループ）
  buffers.ts         プロジェクトバッファと合流バッファ
  index.ts           公開API
```

公開する形はこうします。

```ts
export interface ScheduleInput {
  tasks: Task[];
  resources: Resource[];
  projectStartDate: Date;
  workingHoursPerDay: number;
  bufferConfig: BufferConfig;
}

export interface ScheduleResult {
  tasks: Task[];
  // G-6 でここに chain / iterations / converged が加わる
}

export const recalculateSchedule = (input: ScheduleInput): ScheduleResult;
export const autoSchedule = (
  input: ScheduleInput,
  options?: { reduceEstimateRatio?: number },
): ScheduleResult;
```

ストア側のアクションは薄い受け渡しだけになります。

```ts
recalculateSchedule: (projectStartDate) =>
  set((state) => ({
    tasks: calcRecalculateSchedule({
      tasks: state.tasks,
      resources: state.resources,
      projectStartDate,
      workingHoursPerDay: state.workingHoursPerDay,
      bufferConfig: get().bufferConfig,
    }).tasks,
  })),
```

### 内部の書き方は変えない

現在のコードは `tasks.map(t => ({...t}))` で浅くコピーしてから、その配列の要素を破壊的に
更新しています。**この書き方は維持してください。** 純関数が自分の複製を所有している限り
問題はなく、イミュータブルな更新へ書き換えると差分が大きく膨らみ、振る舞いが変わっていない
ことの確認が難しくなります。今回の目的は移設であって書法の統一ではありません。

## 3. 型の置き場所 — 最大の構造上の判断

`lib/scheduling/` は `Task` と `Resource` の型を必要としますが、これらは `lib/store.ts` が
export しています。このままだと **`store.ts` → `scheduling/` → `store.ts` の循環参照**に
なります。

`lib/store.ts` から import しているファイルは **26件**、うち `Task` 等の型を import して
いるのは **8件**です。

**推奨**: `Task` / `Resource` / `TaskStatus` / `TaskType` / `BufferConfig` などのドメイン型を
`lib/types.ts` へ移し、`lib/store.ts` からは**再 export する**。

```ts
// lib/store.ts
export type { Task, Resource, TaskStatus, TaskType } from "./types";
```

こうすれば既存26ファイルの import は一切変更せずに済みます。新しいコードは `lib/types.ts`
から直接取ればよく、移行は自然に進みます。

**26ファイルを一斉に書き換える案は採りません。** C-2 は「振る舞いを変えない移設」であることを
維持したいので、無関係なファイルを触る量は最小にすべきです。

## 4. テスト戦略 — ゴールデンマスターが要

**これが C-2 の本体です。** 切り出しそのものは機械的ですが、「振る舞いが変わっていないこと」を
証明する手段が現状ありません。

### 手順を守ってください

1. **ゴールデンマスターを先に作る。** 切り出しに着手する前に、現在の実装の出力を固定する
2. そのうえで移設する
3. 各段階でゴールデンマスターが緑のままであることを確認する

**順序が逆になると意味を失います。** 移設後に作ったゴールデンマスターは、移設で入った
バグごと固定してしまいます。

### ゴールデンマスターの作り方

サンプルデータ（`loadSampleData`、27タスク・担当者4人）に対して `autoSchedule` と
`recalculateSchedule` を実行し、全タスクの以下をスナップショットとして JSON へ固定します。

- `id` / `earlyStart` / `earlyFinish` / `lateStart` / `lateFinish` / `slack` / `isCritical`
- `manualStartDate` / `manualEndDate` / `predecessors` / `resourcePredecessors`
- バッファタスクの `type` / `duration`

日付は ISO 文字列で比較します。**ここはローカル日付への変換ではなく機械的な値の比較なので、
`toISOString()` を使って構いません。** AGENTS.md が禁じているのはローカル日付を
`toISOString().split('T')[0]` で日付文字列に変換することであり、この用途は該当しません。

サンプルデータだけでは足りないので、次の合成ケースも用意します。

| ケース | 狙い |
|---|---|
| 直列3タスク・担当者1人 | 最小の資源直列化 |
| 並列2タスク・担当者2人 | 資源依存が生成されないこと |
| 並列2タスク・担当者1人 | 資源依存で直列化されること |
| 合流のあるグラフ | 合流バッファの挿入位置 |
| 週末・祝日をまたぐ | 稼働日への丸め |
| 担当者未設定を含む | 制約なしの扱い |

### 単体テスト

ゴールデンマスターは「変わっていないこと」しか示しません。**「正しいこと」を示す単体テストも
必要**です。切り出した各関数に対して、小さな入力と手計算できる期待値で書きます。

`lib/collaboration/*.test.ts` が良い手本になっています。`node:test` 形式で揃えてください。

## 5. 段階と、それぞれの安全性

各段階の終わりでゴールデンマスターとテスト全件が緑であることを確認します。**段階ごとに
コミットを分けてください。** 問題が出たときに戻せる粒度が要ります。

| 段階 | 内容 | 危険度 |
|---|---|---|
| 1 | `lib/types.ts` を作り、ドメイン型を移設。`store.ts` から再 export | 低（型のみ） |
| 2 | `lib/scheduling/calendar.ts` へ日付ユーティリティを移設 | 低（既に純粋） |
| 3 | **ゴールデンマスターのテストを作成** | なし（追加のみ） |
| 4 | `cpm.ts` へ `recalculateSchedule` の中核を移設 | **中** |
| 5 | `levelResources.ts` へ資源均しを移設 | **高** |
| 6 | `buffers.ts` へバッファ生成を移設 | 中 |
| 7 | ストア側のアクションを薄い受け渡しへ | 低 |

**段階5がいちばん危険です。** `set` の合間に `get().recalculateSchedule()` を挟む現在の流れを、
関数呼び出しの順序として正しく再現する必要があります。順序を1つ入れ替えただけで結果が
変わります。ここだけは差分を丁寧に読んでください。

### 進捗（2026-08-21）

| 段階 | 状態 |
|---|---|
| 1 型の移設 / 2 カレンダー / 3 ゴールデンマスター | PR #22 で完了 |
| 4 `cpm.ts` / 5 `levelResources.ts` | 本PRで完了 |
| 6 `buffers.ts` / 7 ストアの薄型化 | **別PRへ** |

段階6を分けたのは、`autoPlaceFeedingBuffers` が内部で `recalculateSchedule` と `saveData` を
呼ぶ**オーケストレーション**であり、純粋な計算だった段階4・5とは性質が違うためです。
切り出すなら「挿入ロジックだけを移し、呼び出しの流れはストアに残す」形になります。
混ぜるとレビューが難しくなるので分けました。

段階7は、`recalculateSchedule` と `autoSchedule` については本PRで実質的に完了しています
（どちらも薄い受け渡しになりました）。

## 6. C-4（CI の型チェック）との関係

**C-4 を C-2 の前か同時に済ませることを推奨します。**

現在 CI は lint・テスト・ビルド・`index.html` 同期チェックの4つを回していますが、
**`tsc --noEmit` を実行していません**。Next.js のビルドは本体コードしか型検査しないため、
テストファイルの型エラーはどこにも引っかかりません。

実際、`lib/` 配下のテストファイルに **18件の型エラー**が未検出のまま残っています
（`dailyScrumSync.test.ts` 8件、`collaboration/*.test.ts` 7件、`storage/index.test.ts` 3件）。

C-2 はテストファイルを大量に追加する作業です。**型チェックが効いていない状態で書いたテストは、
テスト自身の誤りを検出できません。** 先に土台を直すべきです。

## 7. 検証項目

- ゴールデンマスターが全段階で緑のままであること（**最重要**）
- 切り出した各関数に単体テストがあること
- `npx tsc --noEmit` のエラーが増えていないこと
- `npm test` の件数が増えていること。**0件パスは失敗として扱う**
- `lib/store.ts` の行数が有意に減っていること（目安として3,703行 → 2,800行程度）
- ブラウザで自動計画を実行し、切り出し前後で画面上の日付が変わらないこと
- JST と負のUTCオフセットの両方で確認すること（AGENTS.md の規約）

## 8. リスク

- **段階5で計算の順序を取り違えると、結果が静かに変わります。** ゴールデンマスターが
  それを検出できる唯一の手段です。段階3を飛ばさないこと
- 型の移設（段階1）は26ファイルに影響しうる変更です。再 export により import は変えずに
  済みますが、循環参照が残っていないことを確認してください
- 切り出しの過程で「ついでに直したくなる」箇所が必ず出ます。**C-2 では直さないでください。**
  振る舞いを変えない移設であることが、ゴールデンマスターを信頼できる根拠です。
  気づいた点はロードマップへ起票してください

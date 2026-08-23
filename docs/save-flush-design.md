# B-4 保存待ちの変更が失われる問題の設計

作成: 2026-08-23 / 状態: **設計のみ（実装未着手）**

ロードマップの [B-4](./improvement-roadmap.md#b-4-保存待ちの変更がプロジェクト切り替えで失われる)（P0）
の設計書です。着手前にこの文書の「4. 決めるべき論点」を確認してください。

## 1. 現象（実測で確認済み）

`saveData`（[lib/store.ts:1820](../lib/store.ts)）は `setTimeout` 500ms のデバウンスです。
タイマー本体は `async` ですが `saveData` 自体はタイマーを積んだ時点で解決するため、
**`await get().saveData()` は書き込みを1バイトも待ちません。**

実際にストアへアダプターの差し替えを噛ませて再現しました。タスク名を編集した直後に
`switchProject("B")` を呼ぶと、書き込みは1回だけ発生し、その内容は次のとおりでした。

```
実際に書かれた内容: [ 'B:[]' ]
Aに残っているタスク名: [ '編集前' ]
```

つまり **A への編集は保存されず、遅れて起きた書き込みは切り替え後の状態（B の空データ）を
B へ書いた**ものでした。利用者への通知はありません。`saveState` は `"pending"` のまま
切り替え処理に上書きされて消えます。

**より危険なのは、タイマーが切り替えの途中で発火した場合です。** `switchProject` は
`currentProjectId` とタスク配列を1回の `set` で入れ替えますが（[lib/store.ts:911](../lib/store.ts)）、
デバウンス中の保存は発火時点の `get()` を読むため、**アダプターの差し替えを跨ぐと
別プロジェクトの内容を別プロジェクトのIDへ書き込む余地があります。**

## 2. 影響する経路

ロードマップは3経路と書いていますが、調査したところ **5経路** ありました。

| # | 経路 | 入口 | 何が起きるか |
|---|---|---|---|
| 1 | プロジェクトの切り替え | `switchProject`（[:847](../lib/store.ts)） | 保存待ちの編集が消える |
| 2 | 新規プロジェクトの作成 | `createProject`（[:721](../lib/store.ts)）→ `switchProject` | 同上 |
| 3 | バックアップからの復元 | `restoreBackup`（[:773](../lib/store.ts)）→ `switchProject` | 同上（PR #29 で増えた経路） |
| 4 | **プロジェクトの削除** | `deleteProject`（[:973](../lib/store.ts)）→ `switchProject` | 保存待ちのタイマーが削除済みIDへ書き込み、**消したはずのプロジェクトが復活する** |
| 5 | **保存先の切り替え** | `switchStorageProvider`（[:660](../lib/store.ts)） | `storageManager.setAdapter` を先に呼ぶため、保存待ちの内容が**切り替え先のフォルダへ**書かれる |

経路4と5は未起票です。特に5は「消える」ではなく「意図しない場所へ書かれる」ので、
共有フォルダ連携では他の利用者へも波及します。

さらに **タブを閉じる経路も無防備です。** `beforeunload` / `pagehide` / `visibilitychange`
のハンドラはリポジトリ全体に1件もありません。編集の500ms以内に閉じると同じく失われます。
これは B-4 の範囲外としても構いませんが、同じ `saveDataNow` があれば数行で塞げます。

## 3. 先行実装（`codex/daily-scrum-meeting`）

未マージのまま23コミット残っている `codex/daily-scrum-meeting` に、この問題領域の
先行実装があります。**分岐点が 2026-06-28 で、その後 C-2（スケジュール計算の切り出し）と
G-6 で `lib/store.ts` が大きく変わっているため、そのままは取り込めません。**
テスト基盤も Vitest で、node:test を使う現在の `main` と二重になります。

設計として引き継ぐ価値があるのは次の3点です。

| 仕組み | 内容 | なぜ要るか |
|---|---|---|
| `captureSaveRequest(state)` | 保存内容・`projectId`・`projectName`・アダプターを**呼び出し時点で束ねる** | 発火時に `get()` を読むから他プロジェクトへ書き込む。束ねれば経路4・5も同時に塞がる |
| `enqueueSaveRequest` | `saveQueue` へ繋いで**直列化**する | 並行した保存が古い内容で上書きし合う（巻き戻り）のを防ぐ |
| `saveDataNow()` | タイマーを打ち切って即実行し、**Promise を返す** | 呼び出し側が `await` できる。これが無いと `switchProject` はフラッシュしようがない |

キューに複数の保存が並んだときに版履歴が失われないよう、`savedVersionsByProject` で
直前に確定した `versions` を引き継ぐ仕掛けも入っています（`inheritQueuedVersions`）。
現行 `main` でも `versions` は保存処理の中で伸ばしているため、同じ配慮が要ります。

## 4. 現行 `main` への適用方針

### 4-1. 束ねる文脈が増えている

先行実装の当時、保存は `adapter.saveProject` を直接呼ぶだけでした。現行 `main` は
`commitProjectChange` を経由し、次を参照します（[lib/store.ts:1884](../lib/store.ts) 付近）。

- `collaborativePayloads.get(projectId)` — 差分計算の `before`
- `collaborativeRevisions.get(projectId)` / `collaborativeGenerations.get(projectId)`
- `operationOutbox` と `nextDeviceSequence(deviceId)`

**`before` と `revision` / `generation` は「そのプロジェクトのもの」なので、`projectId` を
束ねれば自然に正しい値を引けます。** `SaveRequest` に持たせるのは `projectId` /
`projectName` / `payload` / `versions` / `adapter` / `actorId` / `deviceId` の7つで足り、
`before` と `revision` は実行時に `projectId` で引き直す形で構いません。
ただし **`adapter` は必ず束ねてください。** 経路5はこれだけが防波堤になります。

### 4-2. 追加する API

```ts
// 待機中のデバウンスを打ち切り、実際の書き込み完了まで待つ
saveDataNow: () => Promise<void>;
```

`saveData` は今までどおり即座に返し、内部でリクエストを組み立ててからタイマーを積みます。
`retrySave`（[lib/store.ts:1815](../lib/store.ts)）は `saveDataNow` を呼ぶだけにできます。

### 4-3. 呼び出し側

5経路の**冒頭**、`set({ isLoading: true })` より前に `await get().saveDataNow()` を置きます。
`switchStorageProvider` は `storageManager.setAdapter` より前でなければ意味がありません。

`loadWorkspace`（[:690](../lib/store.ts)）は起動時にも呼ばれるので、そこでは不要です。
`createProject` / `restoreBackup` / `deleteProject` は内部で `switchProject` を呼びますが、
**`switchProject` の冒頭でフラッシュすれば足りるのは経路1〜4だけ**です。経路3・4は
`switchProject` に入る前に `adapter.saveProject` や `deleteProject` を実行しているため、
**各経路の冒頭にも置く**のが確実です（二重に呼んでも待機中が無ければ即座に返ります）。

## 5. 決めるべき論点

| 論点 | 選択肢 | 推奨 |
|---|---|---|
| フラッシュ中の表示 | (a) `isLoading` で覆う (b) `saveState: "saving"` のまま何もしない | **(b)**。通常は数十msで終わり、`SaveStatus` に既に「保存中」が出る。`isLoading` を先に立てると骨組み表示（F-2）が一瞬挟まって切り替えが重く見える |
| 保存に失敗したとき | (a) 切り替えを中止して警告を残す (b) 続行する | **(a)**。B-4 は「黙って消える」問題なので、続行すると失敗バナー（PR #8）を出したまま画面が別プロジェクトへ移り、何が失われたのか分からなくなる。中止して `saveFailure` を残し、利用者に再試行させる |
| 削除経路（4）の失敗 | 中止すると削除できなくなる | **削除だけは続行**。消すと決めたプロジェクトの保存失敗で操作を止める意味がない。ただし待機中の保存は**破棄**する（削除済みIDへ書かない） |
| `versions` の引き継ぎ | 先行実装と同じ `savedVersionsByProject` を持つか | **持つ**。フラッシュとデバウンスが並ぶと版履歴が片方の古い配列で上書きされる |

## 6. 検証計画

node:test で `lib/store.test.ts` を新設します（`lib/store.ts` は node:test から素で
import できることを確認済み）。アダプターは `storageManager.getAdapter()` のメソッドを
差し替えて観測します。

1. 編集直後に `switchProject` → 元プロジェクトへ編集が保存されている（**現状は失敗する**）
2. 同じことを `createProject` / `restoreBackup` / `deleteProject` で確認する
3. `switchStorageProvider` で、待機中の保存が**切り替え前のアダプター**へ行く
4. 保存が失敗したとき、切り替えが中止され `saveFailure` が残る
5. `saveDataNow` を連続で呼んでも直列に実行され、`versions` が巻き戻らない
6. 削除経路では待機中の保存が破棄され、削除済みIDへの書き込みが起きない

ブラウザでの実測（AGENTS.md の完了基準）は、タスク名を編集した直後にプロジェクトを
切り替え、戻って編集が残っていることを**ブラウザ内部保存と共有フォルダ連携の両方で**
確認します。

スケジュール計算には触らないため、ゴールデンマスターは緑のままであるはずです。
落ちた場合は保存経路が計算へ波及している証拠なので、内容を確認してください。

## 7. 見積もり

| 項目 | 見込み |
|---|---|
| 変更ファイル | `lib/store.ts`（保存処理と5経路）、`lib/store.test.ts`（新規） |
| 追加行数 | 実装 120〜180行、テスト 150〜250行 |
| 難易度 | 設計判断あり。共同編集文脈の束ね方と、失敗時に操作を中止する範囲の線引き |
| 影響範囲 | `saveData` の呼び出し60箇所超、両ストレージアダプター、共同編集の差分生成 |
| 可逆性 | `lib/store.ts` 内に閉じるため戻しやすい。ただし誤ると**データ損失の方向へ**壊れる |

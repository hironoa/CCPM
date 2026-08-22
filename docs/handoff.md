# 作業引き継ぎメモ

最終更新: 2026-08-22

改善作業を別セッション（Claude Code / Codex いずれでも）へ引き継ぐための情報です。
バックログ全体は [improvement-roadmap.md](./improvement-roadmap.md) を参照してください。

## 現在地

ロードマップは39項目、完了14件です。**未着手の P0 はありません。**

直近で入った変更です。

| PR | 内容 |
|---|---|
| [#12](https://github.com/hironoa/CCPM/pull/12) | **G-1** 資源依存の分離 |
| [#13](https://github.com/hironoa/CCPM/pull/13) | 改行コードのLF統一 |
| [#14](https://github.com/hironoa/CCPM/pull/14) | PERT図での資源依存の描き分け |
| [#15](https://github.com/hironoa/CCPM/pull/15) | PERT図のレイアウト改善 |
| [#16](https://github.com/hironoa/CCPM/pull/16) | **G-6** の起票と設計案 |
| [#17](https://github.com/hironoa/CCPM/pull/17) | #13〜#15 を `main` へ取り込む復旧 |
| [#19](https://github.com/hironoa/CCPM/pull/19) | **F-6 / C-3 / H-3** 軽微な修正 |
| [#21](https://github.com/hironoa/CCPM/pull/21) | **C-4** CIへ型チェックを追加 |
| [#22](https://github.com/hironoa/CCPM/pull/22) / [#23](https://github.com/hironoa/CCPM/pull/23) / [#24](https://github.com/hironoa/CCPM/pull/24) | **C-2** スケジュール計算の切り出しとゴールデンマスター |
| [#26](https://github.com/hironoa/CCPM/pull/26) / [#27](https://github.com/hironoa/CCPM/pull/27) | **G-6** クリティカルチェーンの特定 |
| [#29](https://github.com/hironoa/CCPM/pull/29) | **B-3 / I-1** バックアップの出力・復元とタスクのTSV書き出し |
| [#30](https://github.com/hironoa/CCPM/pull/30) | **E-1 / E-2** 日本語を含むフォントスタックの指定 |
| [#31](https://github.com/hironoa/CCPM/pull/31) | **D-2 / D-3** ステータス色とラベルの共通定義 |
| [#32](https://github.com/hironoa/CCPM/pull/32) | WBSのコピー貼り付けでステータスと進捗が壊れる不具合を修正 |
| [#33](https://github.com/hironoa/CCPM/pull/33) | **F-3** ヘッダーを4要素へ整理 / **H-1** ベースラインの型定義 |
| [#34](https://github.com/hironoa/CCPM/pull/34) | **H-1** の型定義とロードマップの記述訂正、**H-6** の起票 |
| [#35](https://github.com/hironoa/CCPM/pull/35) | **H-2** 自動計画によるバッファ設定の上書きを事前に明示 |

#13〜#15 はスタックPRにしたため内容が `main` へ届かず、#17 で取り込み直しました。
経緯と対策は「[スタックPRを作らない](#スタックprを作らない)」を参照してください。

## 次の一手

**未着手の P0 はありません。** G-6 の完了により、当初の最優先課題は片付きました。

| 完了した項目 | PR |
|---|---|
| **A-2** 保存失敗の可視化 | #8 |
| **G-1** 資源依存の蓄積を解消 | #12 |
| **F-6 / C-3 / H-3** 軽微な修正 | #19 |
| **C-4** CIへ型チェックを追加 | #21 |
| **C-2** スケジュール計算の切り出しとゴールデンマスター | #22 / #23 / #24 |
| **G-6** クリティカルチェーンの特定 | #26 / #27 |

**I-1 / B-3** は PR #29 で完了しました。次に着手するなら次の順です。

1. **A-1** Undo と削除確認（M）— WBSの削除は確認なしで即実行され、救済がプロジェクト全体復元しかない。
   削除の即実行は4箇所（`WbsView.tsx:2296`、`PertView.tsx:247`、`PertView.tsx:712`、
   `ResourceView.tsx:319`）で、`confirm()` は全ソースに1件も無い。
   `store.ts` の `deleteTask` は子タスクを削除せず親へ繰り上げるため、親を消すと階層が静かに壊れる。
   これは確認ダイアログだけでは救えず Undo が要る
2. **A-3** ナビゲーションのグループ化と状態の永続化（S）— 13項目がフラットで、
   日常操作と障害時操作が等価。サイドバー開閉状態が保存されない
3. **E-3** 極小文字とコントラストの是正（S）— `text-slate-400` はコントラスト比 約3.0:1 で
   WCAG AA 未達

なお **D-2 / D-3** で片付いたのはタスクステータスの4値だけです。ロードマップが挙げていた
「危険が `red` と `rose`」「警告が `amber`/`orange`/`yellow`」の分裂は**未着手**で、
これらはフィーバーゾーンやバッファ状態という別の意味軸に属します。色指定は全体で約220箇所
ありますが、その大半はステータスと無関係（削除ボタン、クリティカルチェーン表示、エラーなど）
なので、まとめて統一しようとすると規模が S から L へ上がります。

なお PR #29 で「バックアップを取って戻す」手段はできたので、**A-1 の緊急度は下がりました**。
壊しても直前のバックアップまでは戻せます。

### G-6 で分かったこと

- チェーンは**1本の連続した経路として定まる**ようになりました。ただし**サンプルデータでは
  26/27 のまま**です。27タスクを担当者4人で回せば最長経路が本当に26本になるためで、
  実装の問題ではありません（担当者8人なら22件、資源制約なしなら7件）
- **反復収束は実装していません。** 実測で効果が無いどころか悪化し、振動して収束しないことが
  分かったためです。**G-8** として切り出しました。詳細は
  [critical-chain-design.md](./critical-chain-design.md) 第5-3節

## 進め方の方針

**同時に走らせる作業は1本に絞ってください。** PR は常に `main` に対して1本ずつ立てます
（理由は「[スタックPRを作らない](#スタックprを作らない)」）。

依存する変更を複数出したくなったら、分割せず1本のPRにまとめてください。PR #29 は
B-3 の出力と読み戻しを分けようとしましたが、読み戻しが出力側のモジュールに依存するため、
別ブランチにすると必然的にスタックPRになります。片方だけでは機能として成立しないことも
あわせて、1本にまとめました。

P1 に残っている S 項目（E-1・E-2 の日本語フォント、D-2・D-3 のステータス色の共通定義、
H-1 のベースライン型、H-2 の設定集約）は互いにファイルが重ならないので、順に出せます。

## 未対応のまま残していること

**保存のデバウンスとプロジェクト切り替えが競合します。** `saveData` はデバウンスされており、
`switchProject` はそれをフラッシュしません。編集直後にプロジェクトを切り替えたり
バックアップから復元したりすると、保存待ちの変更が失われる可能性があります。

これは元からある挙動でロードマップに項目がありませんが、PR #29 で復元という経路を
1つ増やしました。起票が必要です。

## この作業で得た知見

新しいセッションが同じ落とし穴を踏まないよう、実際に遭遇したものを残します。

### 改行コードはLFへ統一済み

かつて CRLF と LF が混在しており、`app/page.tsx` は511行中391行が CRLF、
`components/WbsView.tsx` は2520行中2485行が CRLF という状態でした。エディタや編集ツールが
ファイル全体を正規化すると1行の修正が数百行の差分に化け、レビューが成立しません。
実際に一度これが起きています。

`.gitattributes` を `* text=auto eol=lf` に置き換え、追跡中の27ファイルを LF へ一括変換
しました。チェックアウト時も LF に固定されるので、今後どのOS・どのツールで触っても
混入しません。

一括変換のコミットは `.git-blame-ignore-revs` へ登録してあります。ローカルで `git blame` を
使う場合は有効化してください。

```
git config blame.ignoreRevsFile .git-blame-ignore-revs
```

**未マージの古いブランチを取り込む際は大きくコンフリクトします。** ファイル全体が差分に
なるためです。rebase する前に、そのブランチ側でも LF へ変換してから当ててください。

### index.html はコミットされたビルド生成物

単一HTML版の `index.html`（約1.3MB）はリポジトリに含まれています。
**ソースを変更したら `npm run build:html` で再生成してコミットする必要があります。**

忘れると単一HTML版だけが古いまま残ります。CI がこれを検出して失敗させるので、
赤くなったら再生成してコミットし直してください。

なお `dist/` は `.gitignore` 対象です。作業後に残さないでください。

### CI について

`.github/workflows/ci.yml` が `main` への push と全PRで以下を実行します。

| ステップ | コマンド |
|---|---|
| 静的検査 | `npm run lint` |
| 単体テスト | `npm test` |
| 単一HTML生成スクリプトのテスト | `npm run test:html` |
| 本番ビルド | `npm run build` |
| 単一HTMLの再生成 | `npm run build:html` |
| `index.html` の同期チェック | `git diff --quiet -- index.html` |

所要は約1分20秒です。Node は22系を指定しています
（`npm test` の `--experimental-strip-types` が Node 22.6 以降でのみ使えるため）。

**`main` ブランチには保護設定がありません。** CI が赤くてもマージできてしまうので、
Settings → Branches で「Require status checks to pass」を有効にすることを推奨します。

### 通知の仕組み（PR #8 で追加）

`lib/notifications.ts` は zustand に依存しない購読可能な軽量ストアです。
React 側は `useSyncExternalStore` で参照しています。

`lib/storage/file-adapter.ts` からも呼ぶ必要があり、`lib/store.ts` に置くと
`store → storage → file-adapter → store` の循環参照になるため独立させています。
新しくトースト通知を出したい場合はこれを使ってください（**A-1** の「元に戻す」など）。

```ts
import { notify } from "@/lib/notifications";

notify({ tone: "error", message: "…", detail: "…" });
```

### スタックPRを作らない

**PRのベースを `main` 以外にしないでください。** 内容が `main` へ届かないまま
「マージ済み」になります。

実際に PR #13〜#15 で発生しました。3本を `main` → A → B → C と積み上げ、4本すべてを
マージしたところ、GitHub上は全部 MERGED になったのに `main` には土台の1本しか
入っていませんでした。B は A へ、C は B へマージされただけで、A が squash マージされた
あと `main` へ再マージされなかったためです。復旧に PR #17 を要しました。

原因はこのリポジトリの運用と GitHub の仕様の組み合わせです。GitHub が子PRのベースを自動で
繰り上げるのは**親ブランチが削除されたとき**ですが、このプロジェクトは
「後片付けでリモートブランチは削除しない」方針なので、この自動リターゲットは
**構造的に発火しません**。積めば必ず同じことが起きます。

依存する変更が複数あるときは、次のどちらかにしてください。

1. 1本ずつ進める。下のPRがマージされたら、次のブランチを新しい `main` へ rebase してからPRを作る
2. 分けても価値が薄いなら、最初から1本のPRにまとめる

やむを得ず積む場合は、下のPRがマージされた直後に子PRのベースを手で繰り上げます。

```
gh pr edit <番号> --base main
```

### マージされたかは内容で確認する

`gh pr list` の MERGED 表示を、内容が `main` に入った証拠として扱わないでください。
**`main` の中身を直接見て確かめます。** そのPRで追加したはずのファイルを名指しで確認するのが
確実です。

```
git fetch origin
git cat-file -e origin/main:lib/pertEdges.ts && echo あり || echo なし
```

squash マージではコミットのSHAが変わるため、`git merge-base --is-ancestor` による判定は
「未マージ」と誤って報告します。この方法は使わないでください。

### Codex に作業させる場所

**Codex が書き込めるのは、Claude Code セッションの作業ディレクトリの git トップレベルだけ
です。プロンプト本文に書いたパスは効きません。**

`git worktree add` で別の場所を作って「ここで作業して」と渡しても、Codex はそこへ書けません。
このプロジェクトで実際に何度も発生し、原因の特定に時間を要しました。

仕組みはこうです。`codex-rescue` は thin wrapper で `codex-companion.mjs task ... --write` を
呼ぶだけであり、**`--cwd` を渡しません**。

1. `resolveCommandCwd()` は `options.cwd` が無いので `process.cwd()`（セッションの cwd）を使う
2. `resolveWorkspaceRoot()` がそこから `git rev-parse --show-toplevel` を取る
3. `startThread(client, cwd, { sandbox: "workspace-write" })` でその root の外は書けなくなる

`~/.codex/config.toml` が `sandbox_mode = "danger-full-access"` でも関係ありません。
プラグインが turn ごとに `workspace-write` を明示的に渡すため、そちらが優先されます。

**対策: Codex に作業させたいブランチは、セッションのワークツリー自身でチェックアウトして
ください。** 別ワークツリーを作って渡してはいけません。

### Codex への依頼は小さく割る

書き込み権限とは別に、**依頼が大きいと Codex は何も書かずに停止します**。実績では、
完遂できたのは対象が1つに絞られていたときだけでした。

| 依頼 | 結果 |
|---|---|
| 型エラー18件の修正 | 完遂 |
| 443行を1ファイルへ移す | 完遂 |
| 設計書と3,700行を読んで6ケースのテストを作る | 35分無反応 |
| 4フェーズに分解しつつ別の関数も移す | 25分無反応 |

対象範囲の行番号や外部依存の一覧を**こちらで調べて表にして渡す**と読む量が減ります。
「早い段階で最初の書き込みを行う」「調べ尽くしてから書き始めない」と明示するのも有効です。

進捗はジョブの状態ではなく**ファイルの更新時刻**で追ってください。実装を終えても報告を
返さずに止まることがあります。

### ワークツリーには node_modules が無い

`git worktree add` で作った作業場所には `node_modules` がありません。そのまま `npm run lint` や
`npm run typecheck` を叩くと、**親リポジトリの古い依存を拾って的外れなエラーで落ちます**。
実際に eslint 8.57.1（`package.json` の指定は 9.39.4）が使われて
`Package subpath './config' is not defined` になり、`vite` 系が見つからず `vite.config.ts` で
型エラーが3件出ました。どちらもコードの問題ではありません。

**作業を始める前に、そのワークツリーで `npm ci` を実行してください。**

### 相対 import には `.ts` 拡張子が要る

`npm test` は Node の型ストリッピング（`--experimental-strip-types`）で動くため、
相対 import に拡張子が無いと `ERR_MODULE_NOT_FOUND` になります。

厄介なのは失敗の見え方です。**テストファイル全体が読み込めず、そのファイルのテストが
1件も登録されないまま「1件失敗」としてだけ数えられます。** 件数を見ていないと、
テストを書いたのに一度も実行されていないことに気づけません。

```
✖ lib/projectBackup.test.ts   ← 中の5ケースは登録すらされていない
ℹ tests 128   ← 127 + 1（ファイル自体の失敗）
```

**テストを追加したら、必ず実行件数が想定どおり増えたかを確認してください。**

### 取り込みは既存リソースを消していた（PR #29 で修正）

`ImportModal` の既定モード `replace` は `resources` を「新規に作った担当者だけ」で
置き換えていました。担当者名がすべて既存だとリソースが全消去され、タスクの `resourceId` が
宙に浮きます。リソース負荷・担当者フィルタ・自動計画の資源制約がすべて機能しなくなります。

既存リソースを残す形へ直しました。既存リソースは `capacity` / `productivity` / `globalUserId` を
持ち、担当者名しか持たない TSV からは作り直せないためです。

### フォント指定は tailwind.config.ts に置く（PR #30）

`app/globals.css` に `body { font-family }` を書いても効きません。このリポジトリは
`font-mono` を **97箇所**、`font-sans` を **4箇所** で使っており、その101箇所の utility クラスに
上書きされてしまうためです。`theme.extend.fontFamily` に定義すれば preflight と両 utility が
同じ定義を参照します。Tailwind は Next ビルドと単一HTMLビルドの両方で postcss を通るので、
これで両方に効きます。

また `app/layout.tsx` の `next/font` は CSS変数方式（`variable: "--font-inter"`）にしてあります。
`inter.className` は body へ `font-family` を直接当てるためスタックを丸ごと上書きするからです。

**`var(--font-inter, ui-sans-serif)` のフォールバックを外さないでください。**
単一HTML版では `next/font` が動かず変数が未定義になります。CSSでは未定義変数を
フォールバック無しで参照すると、**その1項目が飛ばされるのではなく宣言全体が無効**になり、
日本語フォントの指定ごと消えます。

### フォントの実測で分かったこと

- `document.fonts.check` は当てになりません。macOS で未インストールの Meiryo にも
  `true` を返しました。実際に使われるフォントを知るには**文字幅を計測**してください
  （同じ文字列を単一フォント指定と実スタックで描き、幅を比べる）
- **Chrome は `ui-sans-serif` を解釈せず飛ばします。** 欧文は実際には `system-ui` が担います

### 単一HTML版の確認方法

`file://` ではブラウザから開けないことがあります。ローカルに配信すると確実です。

```
npm run build:html
python3 -m http.server 8811
```

### Tailwind の content に lib/ が要る（PR #31）

`tailwind.config.ts` の `content` には `./lib/**` が入っています。**外さないでください。**

Tailwind はソースを静的に走査してクラスを生成します。`lib/taskStatus.ts` のように
`lib/` 配下にクラス名の文字列を置くと、`content` に含めない限りそのクラスのCSSが
生成されず、色が一切当たりません。

壊れ方が厄介です。多くの色は components 側の別用途で偶然生成されるため生き残り、
**その用途にしか使われていない1つだけが消えます。** 実際に `bg-orange-100` の規則が
生成されず、「保留/待ち」バッジの背景だけが失われました。テストも型チェックも通るので、
生成されたCSSを直接確認しないと気づけません。

```
npm run build:html
grep -q "\.bg-orange-100{" index.html && echo あり || echo なし
```

**クラス名を文字列連結で組み立ててはいけません**（`` `bg-${color}-100` `` など）。
同じ理由で生成されません。

### ステータス色とラベルは lib/taskStatus.ts を使う（PR #31）

`TaskStatus` を色やラベルへ写すときは、各ビューで三項演算子を書かずに
`lib/taskStatus.ts` の定数を参照してください。用途別に5つあります。

| 定数 | 用途 |
|---|---|
| `TASK_STATUS_LABEL` | 表示ラベル |
| `TASK_STATUS_BADGE_CLASS` | チップ（背景+文字色） |
| `TASK_STATUS_TEXT_CLASS` | 文字色のみ |
| `TASK_STATUS_SURFACE_CLASS` | 面（背景+境界線）。かんばんの列 |
| `TASK_STATUS_DOT_CLASS` | 小さな丸印 |

「完了」は **green** です。`emerald` を使わないでください。フィーバーチャートが安全ゾーンを
UI上で「安全 (Green)」と表示しており、このアプリの肯定的シグナルは green で確立しています。
`lib/taskStatus.test.ts` が `emerald` の混入を検出します。

### WBSの貼り付けは lib/wbsClipboard.ts を通す（PR #32 で修正）

かつてWBSのコピー/貼り付けには4つの不具合が重なっていました。書き出しが `on_hold` を
「進行中」として出力し、解析が「完了」「未着手」以外をすべて `in_progress` に倒し、
`in_progress` と判定すると**進捗を常に50へ上書き**し、空セルを貼っても `in_progress` が
書き込まれていました。コピーして貼り戻すだけで保留が進行中に化け、75%のタスクが50%になりました。

現在は `lib/wbsClipboard.ts` の純関数を通します。**新しい列の貼り付けを追加するときも
ここへ寄せてください。**

| 関数 | 役割 |
|---|---|
| `resolveAssigneePaste` | 担当者名 → resourceId。未知の名前は `null` |
| `resolveStatusPaste` | ラベル → `TaskStatus`。未知の文字列と空欄は `null` |
| `resolveProgressForStatus` | ステータスと現在の進捗 → 新しい進捗 |

**`null` は「変更しない」を意味します。** 読めない値でデータを書き換えないための設計です。
呼び出し側は `null` のとき `updates` へ何も入れないでください。

**ラベル文字列をべた書きしないでください。** `resolveStatusPaste` は `TASK_STATUS_LABEL` から
逆引きを組み立てています。書き出し側も同じ定数を使うので、片方だけ変更されて往復が壊れる
ことがありません。

進捗の規則（`done`→100、`todo`→0、`on_hold`→現在値を維持、`in_progress`→現在が100か0なら50で
それ以外は維持）は `resolveProgressForStatus` の1箇所だけにあります。ステータス選択の
ドロップダウンも同じ関数を使います。**規則を2箇所に書かないでください。**

### ヘッダーのドロップダウン（PR #33）

ヘッダー右側は `WorkspaceMenu`（ユーザー・保存先）と `DataMenu`
（インポート・バックアップ・復元・タスク出力）へ畳んであります。共通の外枠は
`components/HeaderMenu.tsx` です。新しい項目を足すときはこの2つのどちらかへ入れてください。

**自動計画ボタンと設定の歯車は畳んでいません。** 自動計画はこのアプリの中心的な操作で
繰り返し押すため、メニューの奥に入れると操作数が増えます。ヘッダー左側の
`SaveStatus` / `SyncStatus` / `StaleOutboxNotice` も、保存と同期の状態を常時見せるための
ものなので畳まないでください。

#### 落とし穴が2つあります

**ヘッダー右側のコンテナに `overflow-x-auto` を付けないでください。**
`overflow-y` も `auto` になり、**ドロップダウンのパネルがヘッダーの高さ（約40px）で
縦に切り落とされて見えなくなります。** 実際に一度これが起きました。要素が収まらない場合は
`header` の `flex-wrap` で折り返します。

**パネル内のクリックで無条件に閉じないでください。** `HeaderMenu` は押された要素が
`button` のときだけ閉じます。どのクリックでも閉じると、`select` を開こうとした時点で
パネルごと消えて選べなくなります。これも実際に起きました。

#### 復元ボタンのファイル入力について

`BackupRestoreButton` の `<input type="file">` は `DataMenu` のパネルの中にあります。
パネルは非表示のとき `display:none` の祖先を持ちますが、**要素自体は残るので `change` は
発火します。** ブラウザで実測済みです。パネルをアンマウントする実装に変えると壊れるので
注意してください。

### baseline* は導出値でありスナップショットではない（PR #33 / H-1）

`Task` の `baselineEarlyStart` / `baselineEarlyFinish` / `baselineEndOfFeedingBuffer` は、
**利用者が取得する基準線ではありません。** `lib/scheduling/cpm.ts` が
`recalculateSchedule` のたびに再計算する導出値で、実績ではなく `task.duration` を使った
「遅れが無かった場合の予定」を表します。EVM の PV（出来高計画値）が参照します。

永続化も再水和もされますが、プロジェクト読み込み時に必ず `recalculateSchedule` が走って
上書きされるため、保存された値は使われません。

**ロードマップの H-1 は当初「取得し直すUIも無い」と書いていましたが、これは誤りでした。**
取得し直す対象が存在しません。実際にコードを追って判明したもので、記述は訂正済みです。

利用者が計画時点を明示的に保存し当初計画との差を見る本来のベースラインは、別項目
**H-6** として起票してあります。

### ロードマップの行番号は古くなっている可能性がある

H-1 の記述は `lib/store.ts:1194`, `2971`, `3322` を挙げていましたが、**1194 は無関係な行で、
2971 と 3322 はファイルの範囲外**でした（`lib/store.ts` は現在2,845行）。C-2 で
スケジュール計算を `lib/scheduling/` へ切り出したときに移動したためです。

**ロードマップに書かれた行番号を信じず、着手前に `grep` で現在地を確かめてください。**

### 設定は効果が見える画面に置いたままにする（H-2 の決定）

バッファ方式がガントチャート画面に、フィーバー閾値がフィーバーチャート画面にあるのは
**意図した配置です。設定モーダルへ集約しないでください。**

設定とその効果が同じ画面にあるから、値を動かしながら結果を確かめられます。モーダルへ移すと、
モーダルが画面を覆っている間は効果が見えず、閉じて確認しては開き直す往復が要ります。
2026-08-22 に集約案を検討し、見送ると決めました。

見つけにくさが問題になったときは、移動ではなく**設定画面から該当画面への導線を足して**
ください。両方の利点を保てます。

### 自動計画はバッファ設定を書き換える（PR #35）

CCPMモードで自動計画を実行すると `bufferConfig.type` が `'ratio'` へ変わり、`ratio` も
削減の割合で上書きされます（`app/page.tsx` の実行ボタン）。削った時間の半分を
プロジェクトバッファとして確保するためで、計算としては正しい挙動です。

**この変更は自動計画モーダルで事前に利用者へ提示しています。**判定は
`lib/bufferConfigNotice.ts` の `describeBufferConfigChange` にあります。
上書きの処理を触るときは、この提示も合わせて更新してください。片方だけ変えると、
利用者に嘘を見せることになります。

変化が無いときは何も出しません。変わらないのに警告を出すと、利用者が警告そのものを
読み飛ばすようになるためです。

方式のラベル（比率 / 時間 / 終了日）は `BUFFER_TYPE_LABEL` にあり、ガントチャート画面の
表示と一致させています。**片方だけ変えないでください。**

### AGENTS.md の規約

ルートの `AGENTS.md` に、このリポジトリ固有の禁止事項と完了基準があります。
特に以下は実際に効くので、着手前に読んでください。

- ローカル日付を `toISOString().split('T')[0]` で日付文字列へ変換しない
- スケジュール再計算の基準日を安易に `new Date()` に置き換えない（`projectStartDate` を引き回す）
- `updateTask` などの共有アクションは、Gantt・WBS・Kanban・Daily Scrum の全呼び出し経路を追う
- 永続化スキーマ変更では、Dateの再水和・旧データ互換・両ストレージアダプタの確認を省略しない

### 動作確認の方法

日付やスケジュールに触る変更では、JST と負のUTCオフセットの両方で確認が必要です。
Playwright を使う場合、ブラウザコンテキストのタイムゾーンを指定できます。

```js
const ctx = await browser.newContext({ timezoneId: 'America/Los_Angeles' });
```

保存の失敗経路を再現したい場合は、`localStorage.setItem` を差し替えると実際の
エラーパスを通せます。

```js
await ctx.addInitScript(() => {
  const original = Storage.prototype.setItem;
  Storage.prototype.setItem = function (k, v) {
    if (typeof k === 'string' && k.includes('ccpm') && k.includes('project')) {
      throw new DOMException('保存領域の割り当てを超えました。', 'QuotaExceededError');
    }
    return original.call(this, k, v);
  };
});
```

## 作業の進め方

1. `main` から作業ブランチを切る
2. 変更を加える
3. `npm run lint` / `npm test` / `npm run build` を実行
4. ソースを変えたなら `npm run build:html` で `index.html` を再生成
5. `git diff --stat` で差分量が意図どおりか確認（改行コード事故の検出）
6. ブラウザで対象操作と、保存後の再読み込みを確認
7. コミットして push、ドラフトPRを作成
8. CI が緑になったらレビューへ

1PRの粒度は1つの関心事に絞ってください。
今回、CI 構築と `engines` 修正を保存修正のPRに混ぜてしまい、後から切り出しています。

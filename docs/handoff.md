# 作業引き継ぎメモ

最終更新: 2026-08-20

改善作業を別セッション（Claude Code / Codex いずれでも）へ引き継ぐための情報です。
バックログ全体は [improvement-roadmap.md](./improvement-roadmap.md) を参照してください。

## 現在地

ロードマップは34項目、完了2件（**A-2** / **G-1**）です。

直近で入った変更です。

| PR | 内容 |
|---|---|
| [#12](https://github.com/hironoa/CCPM/pull/12) | **G-1** 資源依存の分離 |
| [#13](https://github.com/hironoa/CCPM/pull/13) | 改行コードのLF統一 |
| [#14](https://github.com/hironoa/CCPM/pull/14) | PERT図での資源依存の描き分け |
| [#15](https://github.com/hironoa/CCPM/pull/15) | PERT図のレイアウト改善 |
| [#16](https://github.com/hironoa/CCPM/pull/16) | **G-6** の起票と設計案 |
| [#17](https://github.com/hironoa/CCPM/pull/17) | #13〜#15 を `main` へ取り込む復旧 |

#13〜#15 はスタックPRにしたため内容が `main` へ届かず、#17 で取り込み直しました。
経緯と対策は「[スタックPRを作らない](#スタックprを作らない)」を参照してください。

## 次の一手 — G-6

**G-6**（ほぼ全タスクがクリティカル判定になりチェーンが特定できない）が、
残る唯一の未着手 P0 です。詳細は
[improvement-roadmap.md](./improvement-roadmap.md) の該当節にまとめてあります。

要点だけ再掲します。

- サンプルデータで27タスク中26タスクがクリティカル判定になる。担当者の割り当てを外すと6タスク
- 資源依存は生成された時点で `後続.開始 == 先行.終了` が成立するため、**定義上ゼロ余裕**
- `isCritical = slack <= 0` という閾値判定（`lib/store.ts:3583`）では
  クリティカルチェーンを1本に特定できない。判定方法そのものの置き換えになる
- フィーバーチャート・バッファ管理・デイリースクラムの重点表示がすべてこの上に乗っている
- **着手前に方針決定が必要**。ロードマップの「方針（着手前に決めること）」を読んでください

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

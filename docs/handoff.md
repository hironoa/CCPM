# 作業引き継ぎメモ

最終更新: 2026-08-19

改善作業を別セッション（Claude Code / Codex いずれでも）へ引き継ぐための情報です。
バックログ全体は [improvement-roadmap.md](./improvement-roadmap.md) を参照してください。

## 現在地

`main` は `a09ae69` の時点です。ロードマップは34項目に増え、完了1件（**A-2**）、
レビュー中1件（**G-1**）です。

進行中のブランチが3本あります。

| ブランチ | 内容 | 状態 |
|---|---|---|
| `codex/g1-resource-predecessors` | **G-1** 資源依存の分離 | [PR #12](https://github.com/hironoa/CCPM/pull/12) レビュー待ち |
| `codex/normalize-line-endings` | 改行コードのLF統一 | 未push |
| `codex/pert-resource-edges` | PERT図での資源依存の描き分け | 作業中 |

後ろ2本は `codex/g1-resource-predecessors` の上に積んであります。PR #12 のマージ後に
順に上げてください。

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

### 改行コードは統一済み（ブランチ上）

かつて CRLF と LF が混在しており、`app/page.tsx` は511行中391行が CRLF、
`components/WbsView.tsx` は2520行中2485行が CRLF という状態でした。
エディタや編集ツールがファイル全体を正規化すると1行の修正が数百行の差分に化け、
レビューが成立しません。実際に一度これが起きています。

`codex/normalize-line-endings` ブランチで対応済みです。`.gitattributes` を
`* text=auto eol=lf` に置き換え、追跡中の27ファイルを LF へ一括変換しました。
チェックアウト時も LF に固定されるので、今後どのOS・どのツールで触っても混入しません。

**このブランチがマージされるまでは、`main` 上で作業する際は依然として注意が必要です。**
変更後は差分の行数を確認してください。

```
git diff --stat
```

意図した変更量と大きく食い違う場合は、既存の改行コードを保つ方法で再適用します。
このとき `git checkout -- <file>` はファイル全体を HEAD から復元するため、
同じファイルへの他の変更も消えます。行単位で戻してください。

一括変換のコミットは `.git-blame-ignore-revs` へ登録してあります。
ローカルで `git blame` を使う場合は有効化してください。

```
git config blame.ignoreRevsFile .git-blame-ignore-revs
```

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

# 作業引き継ぎメモ

最終更新: 2026-08-17

改善作業を別セッション（Claude Code / Codex いずれでも）へ引き継ぐための情報です。
バックログ全体は [improvement-roadmap.md](./improvement-roadmap.md) を参照してください。

## 現在地

`main` は `cce09c0` の時点で、以下が入っています。

```
cce09c0  fix(storage): 保存の失敗と進行状況を画面に表示する (#8)
d045ec9  fix(build): enginesのNode要件を実態に合わせる (#10)
5c830c0  ci: GitHub Actionsで静的検査・テスト・ビルドを実行する (#9)
```

ロードマップ33項目のうち完了は1件（**A-2**）です。
残る最優先は **G-1**（自動計画が生成する依存関係の蓄積）で、これが唯一未対応の P0 です。

## 次の一手 — G-1

詳細な現象・方針・修正箇所・確認項目は
[improvement-roadmap.md](./improvement-roadmap.md) の「G-1 自動計画が生成する依存関係が消えずに蓄積する」節
にまとめてあります。着手前に必ず読んでください。

要点だけ再掲します。

- `lib/store.ts:3162` で合成依存を `task.predecessors` へ直接書いており、再実行時に消えない
- 推奨方針は `Task` に `resourcePredecessors?: string[]` を追加して分離する案
- **永続化スキーマの変更を伴う**ため、旧データ互換・両ストレージアダプタの確認が必須

## この作業で得た知見

新しいセッションが同じ落とし穴を踏まないよう、実際に遭遇したものを残します。

### 改行コードが混在している

`app/page.tsx` と `lib/storage/file-adapter.ts` は CRLF と LF が混在しています
（`app/page.tsx` は511行中391行がCRLF）。

エディタや編集ツールによっては、1行編集しただけでファイル全体が正規化され、
**差分が数百行に膨れます**。実際に一度これが起きました。

対処として、変更後は必ず差分の行数を確認してください。

```
git diff --stat
```

意図した変更量と大きく食い違う場合は、`git checkout -- <file>` で戻し、
既存の改行コードを保つ方法で再適用します。

なお `.gitattributes` にこの2ファイルの `whitespace=cr-at-eol` 宣言が無いため、
CRLF行を追加すると `git diff --check` が `trailing whitespace` を報告します。
これは既存の状態に起因するもので、周辺の行に合わせるのが正解です。
改行コードの統一自体は別作業として扱ってください。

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

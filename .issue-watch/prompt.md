## 依存関係の準備

worktree には `node_modules` がないので、worktree を作ったら、メインのチェックアウトのものをシンボリックリンクで使う。
メインの `node_modules` は、監視スクリプトが Claude の起動前に `npm ci` で最新にしている。

- `ln -s {{REPO_DIR}}/node_modules {{REPO_DIR}}/.claude/worktrees/issue-{{ISSUE}}/node_modules`
- `npm ci` や `npm install` は使えない（許可していない）。`package.json` や `package-lock.json` を変える必要がある Issue は、
  依存関係をそろえられないので、変更せずに理由を Issue にコメントし、`claude-failed` を付けて止める。
- `node_modules` のリンクはコミットしない（`.gitignore` で除外している）。

## テストと確認

AGENTS.md の「テストコマンド」と「完了基準」に従う。worktree で次をすべて実行し、成功させる。

- `npm run lint`
- `npm run typecheck`
- `npm test`（実行件数が 0 件なら失敗として扱う）
- `npm run test:html`
- `npm run build`
- `npm run build:html`（アプリのソースを変えたときは必ず実行する）
- `git diff --check`

ルートの `index.html` はビルドの生成物だが、リポジトリにコミットされている。CI は `npm run build:html` で作り直し、
コミット済みのものと違えば失敗する（`.github/workflows/ci.yml`）。アプリのソースを変えたときは、`npm run build:html` で
作り直した `index.html` も同じコミットに含める。作り直したあと `git status` で `index.html` の変更を確かめる。

開発サーバー（`npm run dev`）は使えない（許可していない）。ブラウザーでの操作確認と、保存後の再読み込みの確認は、
この自動実行ではできないので、PR の本文に「ブラウザーでの操作確認は未実施」と書き、利用者に確認を頼む。
画面の見た目に関わる変更は、`npm run build:html` で作り直したルートの `index.html`（worktree の中）を撮影して確かめる。

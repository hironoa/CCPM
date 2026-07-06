# Standalone HTML Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** CCPM Flowをサーバーなしで`file://`から起動できる単一の`dist/index.html`としてビルドする。

**Architecture:** 既存の`app/page.tsx`と共有コンポーネントをViteの専用エントリーから再利用する。`next/dynamic`だけをViteのaliasでReact互換shimへ差し替え、`vite-plugin-singlefile`でJavaScriptとCSSをHTML内へ埋め込む。

**Tech Stack:** React 18、TypeScript、Vite、`@vitejs/plugin-react`、`vite-plugin-singlefile`、Node.js test runner

---

## File Structure

- Create `standalone/index.html`: ViteビルドのHTML入力。
- Create `standalone/main.tsx`: CSSを読み込み、既存のHome画面をDOMへマウントする。
- Create `standalone/next-dynamic.tsx`: `next/dynamic`をReact.lazyへ変換する単体版専用shim。
- Create `scripts/verify-standalone-html.mjs`: 出力が単一HTMLであり、外部実行資産を参照しないことを検査する。
- Create `scripts/verify-standalone-html.test.mjs`: 検査スクリプトの正常系・異常系を固定する。
- Create `vite.config.ts`: alias、Tailwind対象、単一ファイル出力を設定する。
- Modify `tailwind.config.ts`: `standalone`配下をクラス抽出対象に追加する。
- Modify `package.json`, `package-lock.json`: ビルド依存、`build:html`、検証コマンドを追加する。
- Modify `.gitignore`: 生成物`dist/`を除外する。
- Modify `README.md`: 単一HTMLの生成と起動方法、対象ブラウザを記載する。

### Task 1: 単一HTML検証スクリプト

**Files:**
- Create: `scripts/verify-standalone-html.mjs`
- Create: `scripts/verify-standalone-html.test.mjs`

- [ ] **Step 1: 失敗するテストを書く**

`verifyStandaloneHtml(html, files)`をimportし、インラインCSS・JSだけのHTMLは成功、`<script src>`、stylesheet、追加ファイル、空のHTMLは失敗するテストを作る。

```js
import assert from "node:assert/strict";
import test from "node:test";
import { verifyStandaloneHtml } from "./verify-standalone-html.mjs";

test("accepts one self-contained HTML file", () => {
  assert.doesNotThrow(() => verifyStandaloneHtml(
    '<!doctype html><style>body{margin:0}</style><div id="root"></div><script>window.ok=true</script>',
    ["index.html"],
  ));
});

test("rejects external assets and extra output files", () => {
  assert.throws(() => verifyStandaloneHtml('<script src="app.js"></script>', ["index.html"]));
  assert.throws(() => verifyStandaloneHtml('<link rel="stylesheet" href="app.css">', ["index.html"]));
  assert.throws(() => verifyStandaloneHtml('<script>window.ok=true</script>', ["index.html", "app.js"]));
});
```

- [ ] **Step 2: テストが失敗することを確認する**

Run: `node --test scripts/verify-standalone-html.test.mjs`

Expected: FAIL with `ERR_MODULE_NOT_FOUND`。

- [ ] **Step 3: 最小の検証実装を書く**

`verifyStandaloneHtml`でファイル数、root要素、インラインscript、`script[src]`、`link[rel=stylesheet]`相当を文字列検査する。CLI実行時は`dist/`を読み、違反時に終了コード1を返す。

```js
export function verifyStandaloneHtml(html, files) {
  const violations = [];
  if (files.length !== 1 || files[0] !== "index.html") violations.push("dist must contain only index.html");
  if (!html.includes('id="root"')) violations.push("root element is missing");
  if (!/<script(?:\s[^>]*)?>[\s\S]+<\/script>/i.test(html)) violations.push("inline script is missing");
  if (/<script\b[^>]*\bsrc\s*=/i.test(html)) violations.push("external script is not allowed");
  if (/<link\b[^>]*\brel=["']stylesheet["']/i.test(html)) violations.push("external stylesheet is not allowed");
  if (violations.length) throw new Error(violations.join("\n"));
}
```

- [ ] **Step 4: テストが成功することを確認する**

Run: `node --test scripts/verify-standalone-html.test.mjs`

Expected: PASS。

- [ ] **Step 5: コミットする**

```bash
git add scripts/verify-standalone-html.mjs scripts/verify-standalone-html.test.mjs
git commit -m "test(html): 単一HTML出力の検証を追加"
```

### Task 2: Vite単体版エントリー

**Files:**
- Create: `standalone/index.html`
- Create: `standalone/main.tsx`
- Create: `standalone/next-dynamic.tsx`
- Create: `vite.config.ts`
- Modify: `tailwind.config.ts`
- Modify: `package.json`
- Modify: `package-lock.json`

- [ ] **Step 1: ビルド依存とスクリプトを追加する**

Run: `npm install --save-dev vite @vitejs/plugin-react vite-plugin-singlefile`

`package.json`へ次を追加する。

```json
"build:html": "vite build && node scripts/verify-standalone-html.mjs",
"test:html": "node --test scripts/verify-standalone-html.test.mjs"
```

- [ ] **Step 2: HTML入力とReactエントリーを書く**

`standalone/index.html`に`#root`と`/standalone/main.tsx`を置き、`main.tsx`で既存CSSとHomeを読み込む。

```tsx
import React from "react";
import { createRoot } from "react-dom/client";
import "@/app/globals.css";
import Home from "@/app/page";

createRoot(document.getElementById("root")!).render(
  <React.StrictMode><Home /></React.StrictMode>,
);
```

- [ ] **Step 3: `next/dynamic` shimを書く**

loaderのdefault exportをReact.lazyへ渡し、既存ページの`dynamic(() => import(...), { ssr: false })`をそのまま動かす。

```tsx
import { lazy, Suspense, type ComponentType } from "react";

export default function dynamic<P extends object>(
  loader: () => Promise<{ default: ComponentType<P> }>,
) {
  const Component = lazy(loader);
  return function DynamicComponent(props: P) {
    return <Suspense fallback={null}><Component {...props} /></Suspense>;
  };
}
```

- [ ] **Step 4: Vite設定を書く**

rootを`standalone`、出力をリポジトリ直下の`dist`にし、`@`と`next/dynamic`のalias、React、singlefileを設定する。`process.env.NEXT_PUBLIC_SHARED_FOLDER_COLLABORATION`は`"false"`として定義し、単体版の既定をローカル保存に固定する。

- [ ] **Step 5: Tailwind対象へ単体版を追加する**

`tailwind.config.ts`の`content`へ`./standalone/**/*.{js,ts,jsx,tsx,html}`を追加する。

- [ ] **Step 6: 単一HTMLをビルドする**

Run: `npm run build:html`

Expected: `dist/index.html`が生成され、検証スクリプトが成功する。

- [ ] **Step 7: コミットする**

```bash
git add package.json package-lock.json vite.config.ts tailwind.config.ts standalone
git commit -m "feat(html): 単一HTMLビルドを追加"
```

### Task 3: 配布手順と生成物管理

**Files:**
- Modify: `.gitignore`
- Modify: `README.md`

- [ ] **Step 1: `dist/`を生成物として除外する**

`.gitignore`へ次を追加する。

```gitignore
dist/
```

- [ ] **Step 2: READMEへ利用手順を書く**

`npm ci`、`npm run build:html`、`dist/index.html`のダブルクリック、Chrome/Edge対象、ローカル保存と共有フォルダAPIのブラウザ依存を記載する。

- [ ] **Step 3: コミットする**

```bash
git add .gitignore README.md
git commit -m "docs(html): 単体版の利用手順を追加"
```

### Task 4: 完了検証

**Files:**
- Verify: `dist/index.html`

- [ ] **Step 1: 自動テストを実行する**

Run: `npm test && npm run test:html`

Expected: 全テストPASS。

- [ ] **Step 2: 静的検査と両ビルドを実行する**

Run: `npm run lint && npm run build && npm run build:html && git diff --check`

Expected: 全コマンドが終了コード0。

- [ ] **Step 3: 出力を検査する**

Run: `find dist -maxdepth 2 -type f -print && rg -n '<script[^>]+src=|<link[^>]+rel=["'"']stylesheet' dist/index.html`

Expected: ファイルは`dist/index.html`のみで、`rg`は一致なし。

- [ ] **Step 4: `file://`で実動確認する**

ChromeまたはEdgeで`dist/index.html`を直接開き、ダッシュボード、WBS、ガント、かんばんを切り替える。プロジェクト名を変更して閉じ、同じファイルを再度開いて変更が保持されることを確認する。コンソールに起動を妨げる例外がないことも確認する。

- [ ] **Step 5: 作業ツリーを確認する**

Run: `git status --short --ignored`

Expected: `dist/`はignoredであり、未コミットのソース差分や一時ファイルがない。

### Task 5: 検証済みHTMLのルート配置

**Files:**
- Create: `scripts/publish-standalone-html.mjs`
- Create: `scripts/publish-standalone-html.test.mjs`
- Create: `index.html`
- Modify: `package.json`
- Modify: `README.md`

- [ ] **Step 1: コピー処理の失敗するテストを書く**

一時ディレクトリの`dist/index.html`をルートの`index.html`へコピーし、内容が一致することを確認する。

```js
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { publishStandaloneHtml } from "./publish-standalone-html.mjs";

test("検証済みHTMLをプロジェクトルートへコピーする", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "ccpm-html-"));
  await mkdir(path.join(root, "dist"));
  await writeFile(path.join(root, "dist/index.html"), "<html>standalone</html>");
  await publishStandaloneHtml(root);
  assert.equal(await readFile(path.join(root, "index.html"), "utf8"), "<html>standalone</html>");
});
```

- [ ] **Step 2: テストが失敗することを確認する**

Run: `node --test scripts/publish-standalone-html.test.mjs`

Expected: FAIL with `ERR_MODULE_NOT_FOUND`。

- [ ] **Step 3: Node.jsコピー処理を書く**

`publishStandaloneHtml(rootDirectory)`で`dist/index.html`をルートへコピーし、CLI実行時は現在のプロジェクトルートを対象にする。

```js
import { copyFile } from "node:fs/promises";
import path from "node:path";

export async function publishStandaloneHtml(rootDirectory) {
  await copyFile(
    path.join(rootDirectory, "dist/index.html"),
    path.join(rootDirectory, "index.html"),
  );
}
```

- [ ] **Step 4: テストとビルドコマンドを更新する**

`package.json`の`build:html`末尾へ`node scripts/publish-standalone-html.mjs`を追加し、`test:html`で検証テストとコピーテストの両方を実行する。

```json
"build:html": "vite build && node scripts/verify-standalone-html.mjs && node scripts/publish-standalone-html.mjs",
"test:html": "node --test scripts/verify-standalone-html.test.mjs scripts/publish-standalone-html.test.mjs"
```

- [ ] **Step 5: READMEの配布先を更新する**

配布・ダブルクリック対象をプロジェクトルートの`index.html`へ変更し、`dist/index.html`は中間生成物であることを明記する。

- [ ] **Step 6: ビルドと同一性を検証する**

Run: `npm run test:html && npm run build:html && cmp dist/index.html index.html && git ls-files --error-unmatch index.html`

Expected: テストとビルドが成功し、両HTMLが同一。初回の`git ls-files`だけは追加前のため失敗し、`git add index.html`後に成功する。

- [ ] **Step 7: コミットしてPRへPUSHする**

```bash
git add scripts/publish-standalone-html.mjs scripts/publish-standalone-html.test.mjs package.json README.md index.html
git commit -m "feat(html): 生成HTMLをプロジェクトルートへ配置"
git push
```

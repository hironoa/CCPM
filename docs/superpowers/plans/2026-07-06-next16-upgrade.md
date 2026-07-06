# Next.js 16 Upgrade Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Next.js 14.2.3 / React 18のCCPMをNext.js 16.2.10 / React 19.2.7へ更新し、通常版と単一HTML版の機能・保存動作を維持する。

**Architecture:** Next.js、React、型定義、ESLintを一つの互換ツールチェーンとして更新し、React 19を許容しない利用中ライブラリだけを追加更新する。通常版はNext.js 16既定のTurbopack、単一HTML版は既存のVite経路を維持し、共有するTypeScript・CSS・アプリコードを双方のビルドとブラウザ操作で検証する。

**Tech Stack:** Next.js 16.2.10、React 19.2.7、TypeScript 5、ESLint 9 Flat Config、Turbopack、Vite 8、Tailwind CSS 3、Node.js test runner

---

## File Structure

- Modify `package.json`: Next.js / React / ESLintの互換バージョン、Node.js最低要件、ESLint CLIスクリプトを定義する。
- Modify `package-lock.json`: 更新後の依存解決を固定する。
- Create `eslint.config.mjs`: Next.js Core Web VitalsとTypeScript向けFlat Config、生成物の除外を定義する。
- Delete `.eslintrc.json`: Next.js 14向けlegacy ESLint設定を廃止する。
- Modify `tsconfig.json` only if required by Next.js 16: Next.jsが要求する型生成パスなど、公式生成差分だけを保持する。
- Modify React source files only when a fresh build reports a React 19 incompatibility: refコールバック、JSX名前空間、廃止APIを最小修正する。
- Modify `standalone/next-dynamic.tsx` only when the Vite build or browser check exposes a React 19 `lazy` / `Suspense` incompatibility.
- Do not modify or stage `docs/superpowers/specs/2026-07-06-next16-upgrade-design-review.md`: user-provided review evidence remains outside the implementation commits.

### Task 1: Baseline and compatibility inventory

**Files:**
- Verify: `package.json`
- Verify: `package-lock.json`
- Verify: `app/`
- Verify: `components/`
- Verify: `lib/`
- Verify: `standalone/`

- [ ] **Step 1: Confirm the branch and preserve the user review file**

Run:

```bash
git branch --show-current
git status --short
```

Expected: branch is `codex/next16-upgrade`; the review Markdown may appear as untracked, with no unrelated tracked changes.

- [ ] **Step 2: Record the current runtime and declared framework versions**

Run:

```bash
node --version
npm --version
node -p "JSON.stringify({ next: require('./package.json').dependencies.next, react: require('./package.json').dependencies.react, reactDom: require('./package.json').dependencies['react-dom'], eslint: require('./package.json').devDependencies.eslint })"
```

Expected: Node.js is at least 20.9.0 and the declared baseline is Next.js 14.2.3, React 18, ESLint 8.

- [ ] **Step 3: Run the pre-upgrade automated baseline**

Run each command separately so a pre-existing failure is recorded without hiding later results:

```bash
npm test
npm run test:html
npm run lint
npm run build
npm run build:html
git diff --check
```

Expected: tests and both builds complete; record the exact lint result as the pre-upgrade baseline. Restore generated tracked `index.html` if `build:html` rewrites it without a semantic source change.

- [ ] **Step 4: Inventory React 19-sensitive source patterns**

Run:

```bash
rg -n "useRef\(\)|ref=\{[^}]*=>[^{}]*\(|\bJSX\.|ReactDOM\.(render|hydrate|findDOMNode)|unmountComponentAtNode|defaultProps\s*=|propTypes\s*=" app components lib standalone
rg -n "from ['\"](@dnd-kit|@xyflow/react|recharts|lucide-react|zustand|framer-motion)" app components lib standalone
```

Expected: no argument-less `useRef()` or removed ReactDOM API; imports identify the libraries that actually need peer compatibility checks. Do not remove `framer-motion` merely because it is unused.

### Task 2: Upgrade the framework and lint toolchain

**Files:**
- Modify: `package.json`
- Modify: `package-lock.json`
- Create: `eslint.config.mjs`
- Delete: `.eslintrc.json`

- [ ] **Step 1: Install the exact framework and toolchain versions**

Run:

```bash
npm install --save-exact next@16.2.10 react@19.2.7 react-dom@19.2.7
npm install --save-dev --save-exact eslint@9.39.4 eslint-config-next@16.2.10 @types/react@19.2.17 @types/react-dom@19.2.3
```

Expected: installation succeeds without `--force` or `--legacy-peer-deps`. If npm identifies an incompatible peer, stop and apply Step 2 only to the package named by npm.

- [ ] **Step 2: Update only incompatible, used React libraries**

Check declared peer ranges:

```bash
for package in @dnd-kit/core @dnd-kit/sortable @xyflow/react recharts lucide-react zustand; do npm view "$package@$(node -p "require('./package.json').dependencies['$package']")" peerDependencies --json; done
```

The current Lucide React 0.378.0 range excludes React 19, so update it to the verified compatible release:

```bash
npm install --save-exact lucide-react@1.23.0
```

Expected: `npm install` completes with no React peer conflict. Keep the currently declared versions of `@dnd-kit/*`, `@xyflow/react`, Recharts, and Zustand when their peer ranges already accept React 19.

- [ ] **Step 3: Set the Node.js contract and ESLint command**

Edit `package.json` to include the following fields while preserving all unrelated scripts and dependencies:

```json
{
  "engines": {
    "node": ">=20.9.0"
  },
  "scripts": {
    "lint": "eslint ."
  }
}
```

Expected: `next lint` no longer appears in `package.json`.

- [ ] **Step 4: Replace legacy ESLint config with Flat Config**

Delete `.eslintrc.json` and create `eslint.config.mjs`:

```js
import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  globalIgnores([
    ".next/**",
    "out/**",
    "build/**",
    "dist/**",
    "next-env.d.ts",
    "index.html",
  ]),
]);
```

Expected: generated Next.js, Vite, and published HTML artifacts are not linted; application TypeScript remains covered.

- [ ] **Step 5: Validate dependency resolution from the lockfile**

Run:

```bash
npm ci
npm ls next react react-dom eslint eslint-config-next lucide-react
```

Expected: `npm ci` exits 0; the tree contains Next.js 16.2.10, React / React DOM 19.2.7, ESLint 9.39.4, eslint-config-next 16.2.10, and Lucide React 1.23.0 with no invalid peer markers.

- [ ] **Step 6: Commit the dependency and lint migration**

Run:

```bash
git add package.json package-lock.json eslint.config.mjs .eslintrc.json
git diff --cached --check
git diff --cached --stat
git commit -m "build: Next.js 16とReact 19へ更新"
```

Expected: the commit contains only dependency metadata and ESLint migration files.

### Task 3: Resolve framework and React 19 compatibility errors

**Files:**
- Modify if required: `tsconfig.json`
- Modify if required: exact source files named by `npm run build`
- Modify if required: `standalone/next-dynamic.tsx`

- [ ] **Step 1: Run Next.js 16 type generation and inspect generated config changes**

Run:

```bash
npx next typegen
git diff -- tsconfig.json next-env.d.ts
```

Expected: type generation exits 0. Keep only Next.js-required `tsconfig.json` changes; never stage `next-env.d.ts`.

- [ ] **Step 2: Run the Next.js production build**

Run:

```bash
npm run build
```

Expected: PASS. If it fails, change only the file and API named by the compiler. Allowed React 19 migration shapes are:

```tsx
// Ref callbacks must not implicitly return the assigned value.
ref={(element) => {
  localRef = element;
}}

// Global JSX types move under React for jsx: "preserve".
type ElementName = keyof React.JSX.IntrinsicElements;
```

Do not rewrite valid `useRef<HTMLDivElement>(null)` calls.

- [ ] **Step 3: Run the standalone production build**

Run:

```bash
npm run build:html
```

Expected: Vite builds one verified `dist/index.html` and publishes the verified root `index.html`. If `standalone/next-dynamic.tsx` fails only because its loader type is too narrow, use this React 19-compatible generic shape and no broader shim redesign:

```tsx
import { lazy, Suspense, type ComponentType } from "react";

export default function dynamic<P extends object>(
  loader: () => Promise<{ default: ComponentType<P> }>,
) {
  const Component = lazy(loader);
  return function LoadedComponent(props: P) {
    return (
      <Suspense fallback={null}>
        <Component {...props} />
      </Suspense>
    );
  };
}
```

- [ ] **Step 4: Run lint and classify its output**

Run:

```bash
npm run lint
```

Expected: compare rule IDs and counts with Task 1. Fix errors caused by changed Next.js / React types or the new config. Do not broaden this task into unrelated hook-flow or `no-explicit-any` cleanup; record unchanged pre-existing findings for the final report.

- [ ] **Step 5: Commit only required compatibility changes**

If Steps 1-4 changed tracked files, run:

```bash
git add tsconfig.json standalone/next-dynamic.tsx app components lib
git diff --cached --check
git diff --cached --stat
git commit -m "fix: Next.js 16の互換性問題を修正"
```

Expected: only files proven necessary by a failing build, type generation, or changed lint rule are committed. If no source/config changes were required, skip this commit.

### Task 4: Automated regression verification

**Files:**
- Verify: `lib/**/*.test.ts`
- Verify: `scripts/verify-standalone-html.test.mjs`
- Verify: `scripts/publish-standalone-html.test.mjs`
- Verify: generated `dist/index.html`

- [ ] **Step 1: Run all repository tests**

Run:

```bash
npm test
npm run test:html
```

Expected: all Node.js tests pass. These tests cover library logic and standalone verification/publication, not UI interaction.

- [ ] **Step 2: Re-run lint and both production builds**

Run each independently:

```bash
npm run lint
npm run build
npm run build:html
git diff --check
```

Expected: builds and diff check exit 0. Lint exits 0, or only the unchanged Task 1 baseline remains and is reported explicitly.

- [ ] **Step 3: Verify the standalone artifact contract**

Run:

```bash
find dist -maxdepth 2 -type f -print
rg -n '<script[^>]+src=|<link[^>]+rel=["'"']stylesheet' dist/index.html
```

Expected: `dist/index.html` is the only file; `rg` exits 1 because no external script or stylesheet is present.

- [ ] **Step 4: Confirm the source diff remains in scope**

Run:

```bash
git status --short --ignored
git diff 0cd3fde4 --stat
git diff 0cd3fde4 -- package.json eslint.config.mjs tsconfig.json standalone app components lib
```

Expected: `.next/`, `dist/`, and `node_modules/` are ignored; the user review Markdown remains untracked; no unrelated source, generated type file, or broad formatting change is included.

### Task 5: Browser verification for both delivery paths

**Files:**
- Verify: Next.js app at `http://127.0.0.1:3000`
- Verify: root `index.html` through `file://`

- [ ] **Step 1: Start the Next.js development server**

Run:

```bash
npm run dev
```

Expected: Next.js 16 starts with Turbopack and reports a ready URL without compile errors.

- [ ] **Step 2: Verify the Next.js UI and persistence**

In the browser, open `http://127.0.0.1:3000` and verify:

1. Loading screen reaches the dashboard.
2. Dashboard, WBS, Gantt, PERT, Kanban, EVM, Resource, and Daily Scrum views open.
3. Kanban or Daily Scrum drag-and-drop works (`@dnd-kit`).
4. PERT nodes render (`@xyflow/react`).
5. EVM / Fever / Resource charts render (Recharts).
6. Icons render after the Lucide React update.
7. Change a reversible project setting, reload, and confirm it persists.
8. Browser console has no uncaught error, hydration error, or failed chunk request.

- [ ] **Step 3: Stop the Next.js server**

Send Ctrl-C to the development server.

Expected: the process exits and no server remains listening on port 3000.

- [ ] **Step 4: Verify the standalone UI and persistence**

Open the repository root `index.html` as `file://` and repeat the view, chart, drag-and-drop, icon, reload, and console checks from Step 2. Confirm dynamic views appear after their lazy chunks were inlined and no external asset request is made.

- [ ] **Step 5: Run the final clean-worktree checks**

Run:

```bash
git diff --check
git status --short --ignored
```

Expected: no uncommitted implementation source remains; only the user-provided review Markdown may remain untracked, and generated files are ignored or restored.

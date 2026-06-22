# Next.js 16 Loading Recovery Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Restore reproducible Next.js 16 installation and initial dashboard rendering without downgrading Next.js or React.

**Architecture:** Align the project's ESLint major version with `eslint-config-next@16`, repair Lucide React's React 19 peer compatibility, then use the Next.js 16 flat-config ESLint integration instead of the removed `next lint` command. Retain Next 16's generated TypeScript configuration requirements and ignore generated artifacts. This is a tooling-only change; application data-loading code remains untouched unless the rebuilt application reveals a separate failure.

**Tech Stack:** Next.js 16.2.9, React 19.2.7, TypeScript, ESLint 9, npm, Node.js 20.9+ LTS.

---

### Task 1: Modernize the Next.js 16 lint toolchain

**Files:**
- Create: `eslint.config.mjs`
- Modify: `package.json:5-10,20-22,34-38`
- Modify: `package-lock.json`
- Modify: `tsconfig.json`
- Modify: `.gitignore`

- [ ] **Step 1: Add a failing install regression check**

Run: `npm ci`

Expected: FAIL with `eslint-config-next@16.2.9` requiring ESLint `>=9.0.0` while the project requests ESLint 8; after correcting that, Lucide React 0.378.0's React 18-limited peer range requires its own React 19-compatible upgrade.

- [ ] **Step 2: Update the npm scripts and ESLint dependency**

Change the lint script to `eslint .`, change the ESLint development dependency to `^9.0.0`, and update `lucide-react` to a release whose peer dependencies include React 19. Keep `next`, `react`, `react-dom`, and `eslint-config-next` at their existing Next.js 16 / React 19 versions.

- [ ] **Step 3: Add the flat ESLint configuration**

Create `eslint.config.mjs` containing:

```js
import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTypeScript from "eslint-config-next/typescript";

export default defineConfig([
  ...nextVitals,
  ...nextTypeScript,
  globalIgnores([".next/**", "out/**", "build/**", "next-env.d.ts"]),
]);
```

- [ ] **Step 4: Regenerate dependencies from the corrected graph**

Run: `npm install`

Expected: EXIT 0 without `--legacy-peer-deps` or `--force`; `package-lock.json` records ESLint 9 and a Lucide React release compatible with React 19.

- [ ] **Step 5: Retain Next-generated TypeScript configuration and ignore generated artifacts**

Keep the generated `tsconfig.json` changes required by Next 16, including `jsx: "react-jsx"` and `.next/dev/types/**/*.ts`. Add `node_modules/`, `.next/`, and `next-env.d.ts` to `.gitignore` while retaining `.worktrees/`; remove only the generated artifacts already present.

- [ ] **Step 6: Verify linting**

Run: `npm run lint`

Expected: ESLint runs via its CLI. Resolve only lint errors introduced by the new config; retain existing application behavior.

### Task 2: Verify the loading-screen recovery

**Files:**
- Modify only if Task 1 verification identifies a distinct application defect.

- [ ] **Step 1: Build the production application**

Run: `npm run build`

Expected: EXIT 0.

- [ ] **Step 2: Smoke-test the running application**

Run: `npm run start` and request `http://localhost:3000`.

Expected: HTTP 200 and a rendered application document.

- [ ] **Step 3: Verify initial client rendering**

Open the application in a browser with empty local storage, wait for hydration, and confirm the loading screen is replaced by the dashboard heading `ダッシュボード`.

- [ ] **Step 4: Commit the implementation**

Run: `git add package.json package-lock.json eslint.config.mjs docs/superpowers/plans/2026-06-22-next16-loading-recovery.md && git commit -m "fix: align ESLint with Next 16"`

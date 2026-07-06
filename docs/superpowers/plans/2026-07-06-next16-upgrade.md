# Next.js 16アップグレード実装計画

> **実装担当者向け:** `subagent-driven-development`（推奨）または `executing-plans` を使い、この計画をタスク単位で実行する。進捗はチェックボックス（`- [ ]`）で管理する。

**目標:** Next.js 14.2.3 / React 18のCCPMをNext.js 16.2.10 / React 19.2.7へ更新し、通常版と単一HTML版の機能・保存動作を維持する。

**構成:** Next.js、React、型定義、ESLintを一つの互換ツールチェーンとして更新し、React 19を許容しない利用中ライブラリだけを追加更新する。通常版はNext.js 16既定のTurbopack、単一HTML版は既存のVite経路を維持し、共有するTypeScript・CSS・アプリコードを双方のビルドとブラウザ操作で検証する。

**技術構成:** Next.js 16.2.10、React 19.2.7、TypeScript 5、ESLint 9 Flat Config、Turbopack、Vite 8、Tailwind CSS 3、Node.js標準テストランナー

---

## 変更対象ファイル

- 変更 `package.json`: Next.js / React / ESLintの互換バージョン、Node.js最低要件、ESLint CLIスクリプトを定義する。
- 変更 `package-lock.json`: 更新後の依存解決を固定する。
- 作成 `eslint.config.mjs`: Next.js Core Web VitalsとTypeScript向けFlat Config、生成物の除外を定義する。
- 削除 `.eslintrc.json`: Next.js 14向けの旧ESLint設定を廃止する。
- 条件付き変更 `tsconfig.json`: Next.js 16が要求する場合のみ、型生成パスなど公式生成差分を保持する。
- 条件付き変更 Reactソース: ビルドでReact 19非互換が検出された場合のみ、refコールバック、JSX名前空間、廃止APIを最小修正する。
- 条件付き変更 `standalone/next-dynamic.tsx`: Viteビルドまたはブラウザ確認でReact 19の `lazy` / `Suspense` 非互換が判明した場合のみ修正する。
- 変更・ステージ禁止 `docs/superpowers/specs/2026-07-06-next16-upgrade-design-review.md` および `docs/superpowers/plans/2026-07-06-next16-upgrade-review.md`: ユーザー提供のレビュー資料は実装コミットに含めない。

### タスク1: 更新前の基準値と互換性対象を確認

**確認対象:**
- 確認: `package.json`
- 確認: `package-lock.json`
- 確認: `app/`
- 確認: `components/`
- 確認: `lib/`
- 確認: `standalone/`

- [ ] **手順1: ブランチとレビュー資料の保全を確認**

実行:

```bash
git branch --show-current
git status --short
```

期待結果: ブランチが `codex/next16-upgrade` である。2つのレビュー資料は未追跡で表示されてもよいが、無関係な追跡済み変更は存在しない。

- [ ] **手順2: 現在の実行環境とフレームワークバージョンを記録**

実行:

```bash
node --version
npm --version
node -p "JSON.stringify({ next: require('./package.json').dependencies.next, react: require('./package.json').dependencies.react, reactDom: require('./package.json').dependencies['react-dom'], eslint: require('./package.json').devDependencies.eslint })"
```

期待結果: Node.jsが20.9.0以上で、更新前の宣言値がNext.js 14.2.3、React 18、ESLint 8である。

- [ ] **手順3: 更新前の自動検証結果を記録**

既存の失敗を記録しつつ後続結果も確認できるよう、各コマンドを個別に実行する:

```bash
npm test
npm run test:html
npm run lint
npm run build
npm run build:html
git diff --check
```

期待結果: テストと両方のビルドが完了する。lintの正確な結果を更新前の基準値として記録する。更新前からテストまたはビルドが失敗する場合は、失敗内容と再現コマンドを記録し、アップグレード差分と切り分けられる場合だけ先へ進む。原因を切り分けられない場合はアップグレードを開始せず報告する。`build:html` が内容変更なしに追跡済み `index.html` を書き換えた場合は復元する。

- [ ] **手順4: React 19の影響を受けるコードを確認**

実行:

```bash
rg -n "useRef\(\)|ref=\{[^}]*=>[^{}]*\(|\bJSX\.|ReactDOM\.(render|hydrate|findDOMNode)|unmountComponentAtNode|defaultProps\s*=|propTypes\s*=" app components lib standalone
rg -n "from ['\"](@dnd-kit|@xyflow/react|recharts|lucide-react|zustand|framer-motion)" app components lib standalone
```

期待結果: 最初の `rg` が一致なしの終了コード1なら、検索対象のReact 19非互換パターンは存在しないと判断する。import結果からpeer dependency確認が必要なライブラリを特定する。未使用という理由だけで `framer-motion` は削除しない。

### タスク2: フレームワークとlint環境を更新

**変更対象:**
- 変更: `package.json`
- 変更: `package-lock.json`
- 作成: `eslint.config.mjs`
- 削除: `.eslintrc.json`

- [ ] **手順1: 指定バージョンをインストール**

実行:

```bash
npm install --save-exact next@16.2.10 react@19.2.7 react-dom@19.2.7 lucide-react@0.499.0
npm install --save-dev --save-exact eslint@9.39.4 eslint-config-next@16.2.10 @types/react@19.2.17 @types/react-dom@19.2.3
```

すべて `--save-exact` で固定する。セキュリティ更新を含む将来の依存更新を意図しないタイミングで取り込まず、検証した組み合わせを `package.json` とlockfileの両方で再現するためである。

期待結果: `--force` や `--legacy-peer-deps` なしでインストールが成功する。npmがpeer dependencyの非互換を報告した場合は停止し、手順2で指摘されたパッケージだけを更新する。

- [ ] **手順2: 使用中かつ非互換のReactライブラリだけを更新**

インストール済みパッケージ自身が宣言するpeer dependencyを確認する:

```bash
for package in @dnd-kit/core @dnd-kit/sortable @xyflow/react recharts lucide-react zustand; do
  version=$(npm ls "$package" --json | node -e 'let s=""; process.stdin.on("data", c => s += c).on("end", () => console.log(JSON.parse(s).dependencies[process.argv[1]].version))' "$package")
  npm view "$package@$version" peerDependencies --json
done
```

現在のLucide React 0.378.0はReact 19を許容しない。0.499.0がReact 19を正式に許容する最小の0.xリリースであるため、1.xへのメジャー更新は避けて0.499.0を使用する。

期待結果: Reactのpeer dependency競合がない。`@dnd-kit/*`、`@xyflow/react`、Recharts、ZustandがReact 19を許容している場合は現行バージョンを維持する。Lucide Reactのimport名はタスク3のNext.jsビルドで全件を型検査し、削除・改名されたアイコンがあればその名前だけを現行の対応アイコンへ置換する。

- [ ] **手順3: Node.js要件とESLintコマンドを設定**

無関係なスクリプトと依存関係を維持したまま、`package.json` に次の項目を設定する:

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

期待結果: `package.json` に `next lint` が残っていない。

- [ ] **手順4: 旧ESLint設定をFlat Configへ移行**

`.eslintrc.json` を削除し、`eslint.config.mjs` を作成する:

```bash
git rm .eslintrc.json
```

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

設定のexportと対象ファイルへの解決を確認する:

```bash
node --input-type=module - <<'NODE'
import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
console.log(typeof defineConfig, typeof globalIgnores, Array.isArray(nextVitals), Array.isArray(nextTs));
NODE
npx eslint --print-config app/page.tsx >/dev/null
```

期待結果: `function function true true` が表示され、`--print-config` が終了コード0となる。Next.js、Vite、公開HTMLの生成物はlint対象外となり、アプリのTypeScriptは引き続き検査される。

- [ ] **手順5: lockfileからの依存再現を確認**

実行:

```bash
npm ci
npm ls next react react-dom eslint eslint-config-next lucide-react
```

期待結果: `npm ci` が終了コード0となる。依存ツリーにNext.js 16.2.10、React / React DOM 19.2.7、ESLint 9.39.4、eslint-config-next 16.2.10、Lucide React 0.499.0が含まれ、不正なpeer dependency表示がない。

- [ ] **手順6: 依存関係とlint移行の差分を確認**

実行:

```bash
git diff --check
git diff --stat
git status --short
```

期待結果: この段階ではまだコミットしない。依存関係、ESLint設定、`.eslintrc.json` の削除だけが表示され、互換修正と両ビルド成功を確認してからタスク3手順5で一つの動作可能なコミットにする。

### タスク3: フレームワークとReact 19の互換性問題を解消

**条件付き変更対象:**
- 必要な場合のみ変更: `tsconfig.json`
- 必要な場合のみ変更: `npm run build` が示したソースファイル
- 必要な場合のみ変更: `standalone/next-dynamic.tsx`

- [ ] **手順1: Next.js 16の型を生成し設定差分を確認**

実行:

```bash
npx next --help | rg '^  typegen '
npx next typegen
git diff -- tsconfig.json next-env.d.ts
```

期待結果: CLIヘルプに `typegen` が表示され、型生成が終了コード0となる。Next.jsが要求する `tsconfig.json` の変更だけを保持し、`next-env.d.ts` はステージしない。

- [ ] **手順2: Next.js本番ビルドを実行**

実行:

```bash
npm run build
```

期待結果: 成功する。失敗した場合はコンパイラが示したファイルとAPIだけを変更する。React 19対応で許可する修正例:

```tsx
// refコールバックから代入結果を暗黙に返さない。
ref={(element) => {
  localRef = element;
}}

// jsx: "preserve" ではグローバルJSX型をReact配下へ移す。
type ElementName = keyof React.JSX.IntrinsicElements;
```

有効な `useRef<HTMLDivElement>(null)` は書き換えない。

- [ ] **手順3: 単一HTML版の本番ビルドを実行**

実行:

```bash
npm run build:html
```

期待結果: Viteが検証済みの `dist/index.html` を1ファイル生成し、リポジトリ直下へ検証済み `index.html` を公開する。`standalone/next-dynamic.tsx` のloader型が狭いことだけが失敗原因なら、次のReact 19互換の型へ修正し、shimをそれ以上変更しない:

```tsx
import { lazy, Suspense, type ComponentType } from "react";

export default function dynamic<P extends object>(
  loader: () => Promise<{ default: ComponentType<P> }>,
  _options?: { ssr?: boolean },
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

第2引数はVite用shimでは使用しないが、既存の `dynamic(..., { ssr: false })` 呼び出しとの型互換性を維持するため受け取る。

- [ ] **手順4: lint結果を更新前と比較**

実行:

```bash
npm run lint
```

期待結果: ルールIDと件数をタスク1と比較する。Next.js / Reactの型変更または新設定によるエラーは修正する。無関係なHook処理や `no-explicit-any` の全体整理には広げず、変化のない既存違反は最終報告へ記録する。

- [ ] **手順5: 必要な互換修正だけをコミット**

手順1〜4で追跡済みファイルに変更が生じた場合のみ実行する:

```bash
git add package.json package-lock.json eslint.config.mjs tsconfig.json standalone/next-dynamic.tsx app components lib
git diff --cached --check
git diff --cached --stat
git commit -m "build: Next.js 16とReact 19へ更新"
```

期待結果: 依存関係、ESLint移行、ビルド失敗、型生成、変更されたlintルールによって必要性が確認できた互換修正だけを、一つのビルド可能なコミットとして記録する。`git rm` 済みの `.eslintrc.json` 削除も含まれる。

### タスク4: 自動回帰検証

**確認対象:**
- 確認: `lib/**/*.test.ts`
- 確認: `scripts/verify-standalone-html.test.mjs`
- 確認: `scripts/publish-standalone-html.test.mjs`
- 確認: 生成された `dist/index.html`

- [ ] **手順1: リポジトリ内の全テストを実行**

実行:

```bash
npm test
npm run test:html
```

期待結果: Node.jsテストがすべて成功する。対象はライブラリのロジックと単一HTMLの検証・公開処理であり、UI操作は含まれない。

- [ ] **手順2: lintと両方の本番ビルドを再実行**

各コマンドを個別に実行する:

```bash
npm run lint
npm run build
npm run build:html
git diff --check
```

期待結果: 両ビルドと差分検査が終了コード0となる。lintも終了コード0、またはタスク1から変化のない既存違反だけが残り、その内容を明記できる。

- [ ] **手順3: 単一HTML生成物の条件を確認**

実行:

```bash
find dist -maxdepth 2 -type f -print
rg -n '<script[^>]+src=|<link[^>]+rel=["'"']stylesheet' dist/index.html
```

期待結果: `dist/index.html` だけが存在する。外部スクリプトやスタイルシートがないため、`rg` は一致なしの終了コード1となる。

- [ ] **手順4: ソース差分が要求範囲内であることを確認**

実行:

```bash
git status --short --ignored
base=$(git merge-base HEAD main)
git diff "$base" --stat
git diff "$base" -- package.json eslint.config.mjs tsconfig.json standalone app components lib
```

期待結果: `base` は現在のブランチとmainの共通祖先を指す。`.next/`、`dist/`、`node_modules/` は無視され、レビュー資料は未追跡のままである。無関係なソース、生成型ファイル、広範な整形変更が含まれていない。

### タスク5: 通常版と単一HTML版をブラウザで確認

**確認対象:**
- 確認: `http://127.0.0.1:3000` のNext.jsアプリ
- 確認: `file://` で開くリポジトリ直下の `index.html`

- [ ] **手順1: Next.js開発サーバーを起動**

実行:

```bash
npm run dev
```

期待結果: Next.js 16がTurbopackで起動し、コンパイルエラーなしで接続先URLを表示する。

- [ ] **手順2: Next.js版のUIと保存動作を確認**

ブラウザで `http://127.0.0.1:3000` を開き、次を確認する:

1. 読み込み画面からダッシュボードへ進む。
2. ナビゲーションに表示される全画面を開ける。少なくともダッシュボード、WBS、ガント、PERT、かんばん、EVM、リソース、デイリースクラム、タイムシート、ログ、バージョン、競合センターを確認する。
3. かんばんまたはデイリースクラムのドラッグ&ドロップが動作する（`@dnd-kit`）。
4. PERTノードが表示される（`@xyflow/react`）。
5. EVM、フィーバー、リソースのグラフが表示される（Recharts）。
6. Lucide React更新後もアイコンが表示される。
7. 元に戻せるプロジェクト設定を変更し、再読み込み後も保持される。
8. ブラウザコンソールに未処理例外、hydrationエラー、チャンク取得失敗がない。
9. 共有フォルダ連携が有効な場合、同期状態の表示が崩れていない。

- [ ] **手順3: Next.jsサーバーを停止**

開発サーバーへCtrl-Cを送る。

期待結果: プロセスが終了し、ポート3000で待ち受けるサーバーが残らない。

- [ ] **手順4: 単一HTML版のUIと保存動作を確認**

リポジトリ直下の `index.html` を `file://` で開き、手順2の画面、グラフ、ドラッグ&ドロップ、アイコン、再読み込み、コンソール確認を繰り返す。遅延読み込み対象の画面が表示され、外部資産へのリクエスト、CORSエラー、`file://` で制限されるAPIに起因する例外が発生しないことも確認する。

- [ ] **手順5: 最終的な作業ツリーを確認**

実行:

```bash
git diff --check
git status --short --ignored
```

期待結果: 未コミットの実装ソースが残っていない。未追跡ファイルはユーザー提供の2つのレビュー資料だけで、生成物は無視または復元されている。

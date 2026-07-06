# Next.js 16 アップグレード設計

## 目的

Next.js 14.2.3 / React 18 の現行構成を、2026-07-06時点の最新安定版である Next.js 16.2.10 / React 19.2.7 に更新する。通常のNext.js実行と既存の単一HTML出力を維持し、フレームワーク更新に無関係な機能変更やlintの全体修正は行わない。

## 方針

公式アップグレードガイドとcodemodの変更内容を基準に、差分を確認しながら手動で移行する。14から15、15から16で必要になる変更を一つの作業として適用し、依存関係・設定・アプリコードの互換性をまとめて検証する。

依存パッケージだけを更新する方法は採らない。Next.js 16で廃止された `next lint`、React 19の型、ESLint 9との整合を同時に扱う。

## 変更範囲

- `next` と `eslint-config-next` を16.2.10へ更新する。
- `react`、`react-dom`、対応する型定義をReact 19系へ更新する。
- ESLintを9系へ更新し、`.eslintrc.json` から `eslint.config.mjs` のFlat Configへ移行する。
- `npm run lint` を `eslint .` で実行するよう変更する。
- Next.js 16が要求するNode.js 20.9以上とTypeScript 5.1以上を前提にする。必要なら `package.json` の `engines` でNode.js要件を明示する。
- `next.config.mjs`、`tsconfig.json`、App Routerコードに破壊的変更の影響がある場合、必要最小限の互換修正を行う。
- `vite.config.ts` と `standalone/` の単一HTML用互換レイヤーは、React 19で動作する範囲だけ修正する。
- `package-lock.json` を更新する。

## 対象外

- React Compiler、Cache Componentsなど新機能の有効化
- 既存のlint違反を解消するための広範なリファクタ
- UI、データモデル、永続化スキーマ、共有フォルダ同期仕様の変更
- Next.js更新と無関係な依存パッケージの一括更新

## 移行上の注意

Next.js 16ではTurbopackが `next dev` と `next build` の既定になる。現在の `next.config.mjs` にWebpack固有設定はないため、原則として既定のTurbopackを使用する。互換性問題が出た場合は、原因を特定したうえで必要最小限の設定修正を行い、安易にWebpackへ恒久退避しない。

このアプリのApp Routerには動的ルートがなく、現時点では非同期化された `params`、`searchParams`、`cookies()`、`headers()` の直接利用も見当たらない。そのため主な移行点は依存関係とlint設定になる見込みである。

単一HTML出力はVite経由の別ビルド経路である。Next.jsのビルド成功だけでは完了とせず、`build:html` と生成物検証も必須とする。

## エラー処理

- 依存解決エラーはNext.js、React、型定義、ESLint、`eslint-config-next` のバージョン整合を先に確認する。
- lintに既存違反が現れた場合、更新で新たに生じた問題と既存負債を分離する。既存負債の大規模修正は本作業に含めない。
- 起動時に読み込み画面から進まない場合、状態管理を変更する前に開発サーバーのコンソール、配信チャンク、ブラウザエラー、保存データ読込を確認する。
- Next.jsと単一HTMLの一方だけが失敗する場合、共有アプリコードと各ビルド固有の互換レイヤーを切り分ける。

## 検証

以下を順に実施する。

1. `npm ci`
2. `npm run lint`
3. `npm test`
4. `npm run test:html`
5. `npm run build`
6. `npm run build:html`
7. `git diff --check`
8. 開発サーバーで主要画面の表示、対象操作、保存後の再読み込みを確認する。
9. 単一HTML生成物をブラウザで開き、起動と基本操作を確認する。

lintが既存負債のみで失敗する場合は、件数とルールを記録し、ビルドおよび実動作の結果と分けて報告する。更新で増えた違反は本作業で解消する。

## 完了条件

- Next.js 16.2.10 / React 19.2.7で通常ビルドと開発実行が動作する。
- ESLint CLIへの移行が完了し、`next lint` への参照が残っていない。
- 単一HTMLのビルドと検証が引き続き成功する。
- アプリの主要操作と保存後の再読み込みで退行がない。
- 差分がアップグレードに必要な範囲に限定され、生成物が作業ツリーに残っていない。

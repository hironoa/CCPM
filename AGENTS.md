# AGENTS.md

## プロジェクト構造

- `app/`: Next.js App Router。`page.tsx` は起動処理と画面切替、`api/data/route.ts` は簡易データAPI。
- `components/`: WBS、Gantt、PERT、Kanban、EVMなどの各ビュー。共有状態を複製せず、`lib/store.ts` を経由する。
- `lib/store.ts`: Zustand状態、CCPM・営業日計算、履歴、保存処理の中核。変更時は全ビューへの影響を追う。
- `lib/storage/`: localStorageとFile System Access APIの保存アダプター。保存形式の変更は両方式を対象にする。
- `types/`: 外部ライブラリの型宣言。`SPEC.md` は既存仕様と過去の判断を確認するために使う。

## 実行コマンド

- 依存関係の再現: `npm ci`
- 開発サーバー: `npm run dev`
- 静的検査: `npm run lint`
- 本番ビルド: `npm run build`
- 本番起動: `npm run start`（`npm run build` の後に実行）

## テストコマンド

- 自動テスト基盤と `npm test` は未導入。存在しないテストを実行済み・成功と報告しない。
- 最低限 `npm run lint`、`npm run build`、`git diff --check` を実行する。
- UI・状態変更は開発サーバーで対象操作と、保存後の再読み込みを確認する。
- 日付・スケジュール変更はJSTと負のUTCオフセットの両方で日付ずれを確認する。

## コードスタイル

- TypeScriptのstrict設定を維持し、新しい `any` を避ける。共有データ型は `lib/store.ts` または `lib/storage/types.ts` に置く。
- importは `@/` エイリアスを優先する。Reactは関数コンポーネントとし、ブラウザAPIやHooksを使うファイルだけに `'use client'` を付ける。
- UIは既存のTailwind CSSパターンに合わせ、条件付きclass名には `lib/utils.ts` の `cn` を使う。
- 引用符や改行は変更箇所の周辺に合わせる。要求と無関係な整形や命名変更を混ぜない。

## 禁止事項

- `.next/`、`node_modules/`、`next-env.d.ts`、ログや一時生成物を編集・コミットしない。
- 要求外の依存更新、全体整形、大規模リファクタを同じ変更に混ぜない。
- ローカル日付を `toISOString().split('T')[0]` で日付文字列へ変換しない。
- スケジュール再計算の基準日を安易に `new Date()` に置き換えない。既存の `projectStartDate` を引き回す。
- `lib/store.ts` の共有アクションを、呼び出し元の1画面だけ確認して完了扱いしない。
- 永続化スキーマ変更で、Dateの再水和、旧データ互換、両ストレージアダプターの確認を省略しない。

## 完了基準

- 差分が要求範囲に限定され、`npm run lint`、`npm run build`、`git diff --check` が成功している。既存不具合で実行不能な場合は内容を明記する。
- 変更した操作をブラウザで確認し、保存後の再読み込みでも状態が維持される。
- 共有ストア変更は関連ビュー、日付変更は複数タイムゾーン、保存変更はlocal/file両方式への影響を確認する。
- 開発サーバーなどの一時プロセスを停止し、生成物を作業ツリーに残さない。

## レビュー基準

- データ消失・破損、日付・スケジュールずれ、保存復元、複数ビュー間の不整合、UI退行、型安全性の順で重視する。
- `updateTask` などの共有アクションは、Gantt、WBS、Kanban、Daily Scrumなど全呼び出し経路を追う。
- load/save変更は、loading解除、例外時の挙動、Dateのシリアライズと再水和、履歴保持への影響を確認する。
- ビルド成功だけでロジックを正しいと判断せず、対象操作の実挙動と永続化結果を確認する。

## レビューの言語

- GitHub のコードレビュー（Codex などの自動レビューを含む）では、レビュー本文、指摘のタイトルと本文、レビュー結果の要約を日本語で書く。
- コード、識別子、ファイル名、コマンド、エラーメッセージなどは、必要に応じて原文のまま引用する。

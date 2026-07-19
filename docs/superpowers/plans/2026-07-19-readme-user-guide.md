# CCPM Flow 初心者向けREADME Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 単一HTML版を初めて使う人が、起動から日々の進捗確認まで迷わず進められる、全13ページの実画面画像つきREADMEを作成する。

**Architecture:** `README.md`を利用者向けと開発者向けの二部構成に書き直し、各ページのスクリーンショットを`docs/images/readme/`へ集約する。画面画像はアプリ内のサンプルデータを使って撮影し、説明中の名称と実画面のラベルを一致させる。アプリ本体、永続化形式、ビルド設定は変更しない。

**Tech Stack:** Markdown、PNG、Next.js 16、React 19、ChromeまたはEdge、npm

---

## File Structure

- Modify: `README.md` — 利用者向け操作ガイドと開発者向け再生成手順をまとめる唯一の本文
- Create: `docs/images/readme/overview.png` — 共通ナビゲーションとヘッダーの全体像
- Create: `docs/images/readme/dashboard.png` — ダッシュボード
- Create: `docs/images/readme/wbs.png` — WBS
- Create: `docs/images/readme/pert.png` — PERT図
- Create: `docs/images/readme/resources.png` — リソース負荷
- Create: `docs/images/readme/gantt.png` — ガントチャート
- Create: `docs/images/readme/kanban.png` — かんばん
- Create: `docs/images/readme/timesheet.png` — タイムシート
- Create: `docs/images/readme/daily-scrum.png` — デイリースクラム
- Create: `docs/images/readme/evm.png` — EVMチャート
- Create: `docs/images/readme/fever.png` — フィーバーチャート
- Create: `docs/images/readme/logs.png` — すべてのログ
- Create: `docs/images/readme/versions.png` — 履歴管理
- Create: `docs/images/readme/conflicts.png` — 競合センター

### Task 1: READMEの骨組みと画面説明表を作る

**Files:**
- Modify: `README.md`

- [ ] **Step 1: 既存READMEの情報を退避せずに棚卸しする**

Run:

```bash
sed -n '1,240p' README.md
rg -n "navItems|自動計画|インポート|プロジェクト設定|ブラウザ内部保存|ローカル/共有フォルダ連携" app/page.tsx
```

Expected: 現在の単一HTML版・開発サーバー手順と、共通ヘッダーの実ラベルを確認できる。

- [ ] **Step 2: 全13ページの主要操作をソースと照合する**

Run:

```bash
rg -n "button|select|input|h1|h2|h3|title=" \
  components/DashboardView.tsx components/WbsView.tsx components/PertView.tsx \
  components/ResourceView.tsx components/GanttView.tsx components/KanbanView.tsx \
  components/TimesheetView.tsx components/DailyScrumView.tsx components/EvmView.tsx \
  components/FeverView.tsx components/LogsView.tsx components/VersionsView.tsx \
  components/ConflictCenterView.tsx
```

Expected: READMEで使用するボタン名、選択項目、見出しを実装から確認できる。

- [ ] **Step 3: READMEを二部構成へ書き換える**

`README.md`へ、次の順序で見出しと目次を作成する。

```markdown
# CCPM Flow

## 利用者向けガイド
### 1. CCPM Flowでできること
### 2. 単一HTML版を起動する
### 3. 画面の共通部分
### 4. 最初に行う設定
### 5. おすすめの利用順序
### 6. ページ別ガイド
### 7. インポート・自動計画・プロジェクト設定
### 8. データの保存と共有
### 9. よくある質問
### 10. 用語集

## 開発者向け
```

「利用者向けガイド」では`index.html`をChromeまたはEdgeで開く方法だけを説明し、「開発者向け」の冒頭には利用者には不要な章であることを明記する。

- [ ] **Step 4: README骨組みの差分を確認する**

Run:

```bash
git diff --check
git diff -- README.md
```

Expected: 不要なバナー画像を除去し、既存の単一HTMLビルド情報を開発者向けへ保持した差分だけが表示される。

- [ ] **Step 5: README骨組みをコミットする**

```bash
git add README.md
git commit -m "docs: READMEを初心者向け構成へ整理"
```

### Task 2: サンプルデータで全ページの実画面画像を作る

**Files:**
- Create: `docs/images/readme/overview.png`
- Create: `docs/images/readme/dashboard.png`
- Create: `docs/images/readme/wbs.png`
- Create: `docs/images/readme/pert.png`
- Create: `docs/images/readme/resources.png`
- Create: `docs/images/readme/gantt.png`
- Create: `docs/images/readme/kanban.png`
- Create: `docs/images/readme/timesheet.png`
- Create: `docs/images/readme/daily-scrum.png`
- Create: `docs/images/readme/evm.png`
- Create: `docs/images/readme/fever.png`
- Create: `docs/images/readme/logs.png`
- Create: `docs/images/readme/versions.png`
- Create: `docs/images/readme/conflicts.png`

- [ ] **Step 1: 開発サーバーを起動する**

Run:

```bash
npm run dev
```

Expected: `http://localhost:3000`でCCPM Flowが表示される。ポートが使用中なら、起動時に表示された代替ポートを使う。

- [ ] **Step 2: 架空のサンプルプロジェクトを準備する**

ブラウザでダッシュボードを開き、「サンプルデータを読み込む」を押す。プロジェクト名、タスク、担当者が架空のデータであることを確認し、ヘッダーのユーザーを1名選択する。

Expected: WBS、PERT図、リソース負荷、ガントチャート、かんばんに説明可能なタスクと担当者が表示される。

- [ ] **Step 3: 日々の更新画面に必要な状態を作る**

タイムシートでサンプルタスクへ当日の実績工数を入力し、デイリースクラムで「今日やること」が表示される状態にする。ダッシュボード、EVM、フィーバーチャート、すべてのログを再確認する。

Expected: 進捗系ページに空ではないグラフまたは履歴が表示され、実案件情報は含まれない。

- [ ] **Step 4: 画面幅を統一して14枚を撮影する**

ブラウザ表示領域を1440×900程度に統一し、ブラウザのアドレスバーや個人情報を含めず、各ページの主要部分が読めるPNGを指定ファイル名で保存する。長い画面は最も重要な操作領域が入る位置で撮影する。

競合センターに競合がない場合は、空の状態が正常であることを示す画像として撮影し、README本文でその意味を説明する。アプリのデータやコードを改変して架空の競合を注入しない。

- [ ] **Step 5: 画像を目視確認する**

Run:

```bash
file docs/images/readme/*.png
du -h docs/images/readme/*.png
```

Expected: 14ファイルすべてがPNGとして認識され、文字が判読でき、極端に大きいファイルがない。

- [ ] **Step 6: 画像をコミットする**

```bash
git add docs/images/readme
git commit -m "docs: 操作ガイド用の画面画像を追加"
```

### Task 3: 各ページの初心者向け説明を完成させる

**Files:**
- Modify: `README.md`

- [ ] **Step 1: 共通操作とおすすめ利用順序を書く**

次の流れを、画面上のラベルを使った番号付き手順で説明する。

```text
1. プロジェクトを作成・選択する
2. リソース負荷で担当者を登録する
3. WBSでタスク、工数、担当者、先行タスクを設定する
4. 自動計画を実行する
5. ガントチャートとリソース負荷で計画を確認する
6. タイムシートで実績と残工数を更新する
7. デイリースクラムで当日の状況を共有する
8. ダッシュボード、EVM、フィーバーチャートで進捗を確認する
```

- [ ] **Step 2: 計画作成ページ6種を書く**

ダッシュボード、WBS、PERT図、リソース負荷、ガントチャート、かんばんについて、それぞれ次のテンプレートを埋める。

```markdown
#### ページ名

> このページの目的を一文で説明します。

![ページ名](docs/images/readme/file-name.png)

**最初に行う操作**

1. 実画面のラベルを使った操作

**主な見方**

- 判断に使う表示の意味

**注意点**

- 保存や他画面への影響
```

- [ ] **Step 3: 日々の更新ページ2種を書く**

タイムシートとデイリースクラムを同じテンプレートで説明する。タイムシートを日々の実績・残工数更新の基本画面、デイリースクラムを朝会での確認・更新漏れの補助画面として区別する。

- [ ] **Step 4: 分析・履歴・競合ページ5種を書く**

EVMチャート、フィーバーチャート、すべてのログ、履歴管理、競合センターを同じテンプレートで説明する。競合センターが空の場合は異常ではなく、解決が必要な同時編集がない状態であることを明記する。

- [ ] **Step 5: 本文と画像リンクを確認する**

Run:

```bash
rg -n "docs/images/readme/.*\.png" README.md
for image in docs/images/readme/*.png; do rg -q "${image#./}" README.md || printf '未参照: %s\n' "$image"; done
```

Expected: 14枚がREADMEから参照され、「未参照」が出力されない。

- [ ] **Step 6: ページ別ガイドをコミットする**

```bash
git add README.md
git commit -m "docs: 全ページの操作ガイドを追加"
```

### Task 4: 保存・FAQ・用語集・開発者向け手順を完成させる

**Files:**
- Modify: `README.md`

- [ ] **Step 1: 保存と共有フォルダの説明を書く**

「ブラウザ内部保存」と「ローカル/共有フォルダ連携」を分けて説明する。単一HTML版では同じブラウザで同じ場所の`index.html`を開くこと、ブラウザのデータ消去や端末変更で内部保存データを参照できなくなる可能性、共有フォルダはChromeまたはEdgeの許可が必要であることを明記する。

- [ ] **Step 2: FAQと用語集を書く**

FAQには少なくとも「画面が空」「保存先を変えたい」「別のPCと共有したい」「計画が更新されない」「競合センターに項目が出た」を含める。用語集には少なくともWBS、先行タスク、クリティカルチェーン、プロジェクトバッファ、フィーディングバッファ、EVM、残工数を含める。

- [ ] **Step 3: 開発者向け手順を書く**

章の冒頭に利用者には不要であることを記載し、次のコマンドと用途を掲載する。

```bash
npm ci
npm run dev
npm run lint
npm test
npm run build
npm run build:html
npm run test:html
```

単一HTML版はプロジェクトルートの`index.html`へ発行され、`dist/index.html`はビルド途中の生成物であることを説明する。

- [ ] **Step 4: README全文を読み直す**

Run:

```bash
rg -n "開発サーバー|npm run dev|index.html|Chrome|Edge|ブラウザ内部保存|共有フォルダ" README.md
```

Expected: 利用者向け起動手順には単一HTML版だけがあり、開発サーバーは「開発者向け」にだけ記載されている。

- [ ] **Step 5: 補足章をコミットする**

```bash
git add README.md
git commit -m "docs: 保存方法と開発者向け手順を追記"
```

### Task 5: 最終検証と差分確認を行う

**Files:**
- Verify: `README.md`
- Verify: `docs/images/readme/*.png`

- [ ] **Step 1: Markdownの参照先を検証する**

Run:

```bash
node - <<'NODE'
const fs = require('fs');
const path = require('path');
const readme = fs.readFileSync('README.md', 'utf8');
const links = [...readme.matchAll(/!\[[^\]]*\]\(([^)]+)\)/g)].map((match) => match[1]);
const missing = links.filter((link) => !fs.existsSync(path.resolve(link)));
if (missing.length) {
  console.error('Missing image links:', missing.join(', '));
  process.exit(1);
}
console.log(`Validated ${links.length} image links`);
NODE
```

Expected: `Validated 14 image links`と表示される。

- [ ] **Step 2: リポジトリの静的検証を行う**

Run:

```bash
npm run lint
npm test
npm run build
npm run build:html
npm run test:html
git diff --check
```

Expected: すべて終了コード0。失敗した場合は、README変更による失敗か既存問題かを切り分け、未確認の結果を成功と記載しない。

- [ ] **Step 3: 最終差分を確認する**

Run:

```bash
git status --short
git diff main...HEAD --stat
git diff main...HEAD -- README.md docs/images/readme
```

Expected: README、操作ガイド画像、承認済み設計書、実装計画だけが差分に含まれ、アプリ本体と生成物に意図しない変更がない。

- [ ] **Step 4: 一時プロセスを停止する**

開発サーバーとvisual companionを停止し、`.next/`、`dist/`、ログ、一時ファイルが追跡対象に残っていないことを確認する。

- [ ] **Step 5: 最終状態を確認する**

Run:

```bash
git status --short --branch
git log --oneline main..HEAD
```

Expected: 作業ツリーがクリーンで、README作成に関するコミットだけが並ぶ。

<div align="center">
<img width="1200" height="475" alt="GHBanner" src="https://ai.google.dev/static/site-assets/images/share-ais-513315318.png" />
</div>

# CCPM Flow

## 単一HTML版を作成する

Node.jsをインストールした開発環境で、次のコマンドを実行します。

```bash
npm ci
npm run build:html
```

生成されたプロジェクトルートの`index.html`には、実行に必要なJavaScriptとCSSがすべて埋め込まれています。このファイルだけを配布でき、ChromeまたはEdgeでダブルクリックすると、Webサーバーやインターネット接続なしで起動します。`dist/index.html`はビルド途中の生成物で、検証後にルートへ自動コピーされます。

プロジェクトデータはブラウザのLocalStorageに保存されます。同じブラウザで同じ場所の`index.html`を開いてください。`file://`からの共有フォルダ接続はブラウザのセキュリティ制約に左右されるため、単一HTML版ではローカル保存を既定としています。

## 開発サーバーで実行する

前提条件: Node.js

```bash
npm ci
npm run dev
```

ブラウザで`http://localhost:3000`を開きます。

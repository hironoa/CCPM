import assert from "node:assert/strict";
import test from "node:test";

import { verifyStandaloneHtml } from "./verify-standalone-html.mjs";

test("インラインCSSとJavaScriptだけを含む単一HTMLを受け入れる", () => {
  assert.doesNotThrow(() =>
    verifyStandaloneHtml(
      '<!doctype html><style>body{margin:0}</style><div id="root"></div><script>window.ok=true</script>',
      ["index.html"],
    ),
  );
});

test("外部JavaScript参照を拒否する", () => {
  assert.throws(
    () =>
      verifyStandaloneHtml(
        '<div id="root"></div><script src="app.js"></script>',
        ["index.html"],
      ),
    /external script/i,
  );
});

test("外部CSS参照を拒否する", () => {
  assert.throws(
    () =>
      verifyStandaloneHtml(
        '<div id="root"></div><link rel="stylesheet" href="app.css"><script>window.ok=true</script>',
        ["index.html"],
      ),
    /external stylesheet/i,
  );
});

test("追加の出力ファイルを拒否する", () => {
  assert.throws(
    () =>
      verifyStandaloneHtml(
        '<div id="root"></div><script>window.ok=true</script>',
        ["index.html", "app.js"],
      ),
    /only index\.html/i,
  );
});

test("アプリを起動できない空のHTMLを拒否する", () => {
  assert.throws(
    () => verifyStandaloneHtml("<!doctype html>", ["index.html"]),
    /root element|inline script/i,
  );
});

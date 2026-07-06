import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { publishStandaloneHtml } from "./publish-standalone-html.mjs";

test("検証済みHTMLをプロジェクトルートへコピーする", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "ccpm-html-"));

  try {
    await mkdir(path.join(root, "dist"));
    await writeFile(
      path.join(root, "dist/index.html"),
      "<html>standalone</html>",
    );

    await publishStandaloneHtml(root);

    assert.equal(
      await readFile(path.join(root, "index.html"), "utf8"),
      "<html>standalone</html>",
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

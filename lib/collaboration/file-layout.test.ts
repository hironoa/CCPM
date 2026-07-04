import assert from "node:assert/strict";
import test from "node:test";

import {
  projectHeadPath,
  projectSegmentPath,
  snapshotPath,
  workspaceHeadPath,
} from "./file-layout.ts";

test("端末別headとsegmentのパスを生成する", () => {
  assert.equal(projectHeadPath("p1", "d1"), "changes/project_p1/d1_head.json");
  assert.equal(projectSegmentPath("p1", "d1", 3), "changes/project_p1/d1_000003.json");
  assert.equal(workspaceHeadPath("d1"), "workspace_changes/d1_head.json");
  assert.equal(snapshotPath("p1", "s1"), "snapshots/project_p1/s1.json");
});

test("パスとして危険なIDを拒否する", () => {
  for (const value of ["../p1", "a/b", "a\\b", "a\u0000b", ".."])
    assert.throws(() => projectHeadPath(value, "d1"));
});

import assert from "node:assert/strict";
import test from "node:test";

import type { PersistenceAdapter } from "../storage/types.ts";
import { startWorkspaceSync } from "./sync-lifecycle.ts";

const adapter = (collaborative: boolean): PersistenceAdapter => ({
  id: "file", name: "file", description: "file", isReady: () => true,
  listProjects: async () => [], loadProject: async () => null,
  saveProject: async () => undefined, deleteProject: async () => undefined,
  loadGlobalUsers: async () => [], saveGlobalUsers: async () => undefined,
  ...(collaborative ? {
    supportsCollaboration: true as const,
    listHeads: async () => [], readOperations: async () => [],
    appendOperations: async () => ({ deviceId: "d", deviceSequence: 1, revision: {}, segment: 1, operationCount: 1, updatedAt: "" }),
    listSnapshots: async () => [], writeSnapshot: async () => undefined,
  } : {}),
});

test("共同編集adapterとprojectが揃った時だけ同期を開始する", () => {
  let starts = 0;
  const createService = () => ({ start: () => { starts += 1; }, stop: () => undefined });
  assert.equal(startWorkspaceSync(adapter(false), "p1", createService), null);
  assert.equal(startWorkspaceSync(adapter(true), null, createService), null);
  const service = startWorkspaceSync(adapter(true), "p1", createService);
  assert.ok(service);
  assert.equal(starts, 1);
});

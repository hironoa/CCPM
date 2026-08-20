import assert from "node:assert/strict";
import test from "node:test";

import type { CollaborativePersistenceAdapter } from "./collaborative-types.ts";
import { StorageManager } from "./index.ts";
import type { PersistenceAdapter } from "./types.ts";

const adapter = (id: string): PersistenceAdapter => ({
  id,
  name: id,
  description: id,
  connect: async () => undefined,
  restoreConnection: async () => true,
  isReady: () => true,
  listProjects: async () => [],
  loadProject: async () => null,
  saveProject: async () => undefined,
  deleteProject: async () => undefined,
  loadGlobalUsers: async () => [],
  saveGlobalUsers: async () => undefined,
});

const collaborativeAdapter = (
  base: PersistenceAdapter,
): CollaborativePersistenceAdapter => ({
  ...base,
  supportsCollaboration: true,
  listHeads: async () => [],
  readOperations: async () => [],
  appendOperations: async () => ({
    deviceId: "d1", deviceSequence: 1, revision: {}, segment: 1,
    operationCount: 0, updatedAt: "",
  }),
  listSnapshots: async () => [],
  writeSnapshot: async () => undefined,
});

test("共有フォルダ選択時は共同編集アダプターを有効にする", async () => {
  const local = adapter("local");
  const file = adapter("file");
  const collaborative = collaborativeAdapter(file);
  const manager = new StorageManager({
    adapters: [local, file],
    collaborationEnabled: true,
    createCollaborativeAdapter: (base) => {
      assert.equal(base, file);
      return collaborative;
    },
  });

  await manager.setAdapter("file");
  assert.equal(manager.getAdapter(), collaborative);
});

test("機能無効時は従来のファイルアダプターを維持する", async () => {
  const local = adapter("local");
  const file = adapter("file");
  const manager = new StorageManager({
    adapters: [local, file],
    collaborationEnabled: false,
  });

  await manager.setAdapter("file");
  assert.equal(manager.getAdapter(), file);
});

test("保存済み共有フォルダの復元時も共同編集アダプターへ切り替える", async () => {
  const local = adapter("local");
  const file = adapter("file");
  const collaborative = collaborativeAdapter(file);
  const manager = new StorageManager({
    adapters: [local, file],
    collaborationEnabled: true,
    createCollaborativeAdapter: () => collaborative,
  });

  assert.equal(await manager.restoreAdapter("file"), true);
  assert.equal(manager.getAdapter(), collaborative);
});

test("共同編集は明示的に有効化しない限り従来アダプターを維持する", async () => {
  const local = adapter("local");
  const file = adapter("file");
  const collaborative = collaborativeAdapter(file);
  const manager = new StorageManager({
    adapters: [local, file],
    createCollaborativeAdapter: () => collaborative,
  });
  await manager.setAdapter("file");
  assert.equal(manager.getAdapter(), file);
});

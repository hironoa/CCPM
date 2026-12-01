import assert from "node:assert/strict";
import test from "node:test";
import { FileStorageAdapter } from "./file-adapter.ts";
import { CollaborativeFileStorageAdapter, type CollaborationFileStore } from "./collaborative-file-adapter.ts";
import { diffProjectData } from "../collaboration/shared-change.ts";

// File System Access API のJSON入出力をメモリ上のファイルで確認する。
const fileAdapter = async () => {
  const files = new Map<string, string>([["workspace_meta.json", '{"projects":[]}']]);
  const handle = { name: "workspace", queryPermission: async () => "granted",
    getFileHandle: async (name: string) => ({
      getFile: async () => ({ text: async () => files.get(name) ?? "null" }),
      createWritable: async () => ({ write: async (text: string) => { files.set(name, text); }, close: async () => {} }),
    }),
  } as unknown as FileSystemDirectoryHandle;
  const adapter = new FileStorageAdapter({ load: async () => handle, save: async () => {}, clear: async () => {} });
  assert.equal(await adapter.restoreConnection(), true);
  return adapter;
};
class MemoryFiles implements CollaborationFileStore {
  files = new Map<string, string>();
  async read(path: string) { return this.files.get(path) ?? null; }
  async write(path: string, text: string) { this.files.set(path, text); }
  async list(prefix: string) { return [...this.files.keys()].filter((path) => path.startsWith(prefix)); }
  async remove(path: string) { this.files.delete(path); }
}

test("ファイル保存で印を往復し、確定後は項目を残さない", async () => {
  const adapter = await fileAdapter();
  const data = { tasks: [{ id: "a", duration: 8, isUnestimated: true }] };
  await adapter.saveProject("p1", "project", data);
  assert.deepEqual(await adapter.loadProject("p1"), data);
  const cleared = { tasks: [{ id: "a", duration: 8 }] };
  await adapter.saveProject("p1", "project", cleared);
  assert.deepEqual(await adapter.loadProject("p1"), cleared);
});

test("共同ファイルの保存・snapshot・操作ログで印の付与と削除が往復する", async () => {
  const adapter = new CollaborativeFileStorageAdapter(await fileAdapter(), new MemoryFiles(), "d1");
  const marked = { tasks: [{ id: "a", duration: 8, isUnestimated: true }] };
  await adapter.saveProject("p1", "project", marked);
  assert.deepEqual(await adapter.loadProject("p1"), marked);
  await adapter.writeSnapshot({ projectId: "p1", snapshotId: "s1", schemaVersion: 1, syncGeneration: 0,
    revision: {}, appliedOperationIds: [], createdAt: "2026-01-05T00:00:00.000Z", data: marked });
  assert.deepEqual(await adapter.loadProject("p1"), marked);
  let sequence = 0;
  const context = { actorId: "u1", deviceId: "d1", projectId: "p1", revision: {}, nextSequence: () => ++sequence };
  const cleared = { tasks: [{ id: "a", duration: 8 }] };
  const operations = diffProjectData(context, marked, cleared);
  const scope = { kind: "project" as const, projectId: "p1" };
  await adapter.appendOperations(scope, operations);
  assert.deepEqual(await adapter.readOperations(scope, {}), JSON.parse(JSON.stringify(operations)));
});


test("実績日付はファイル保存と共同ファイルsnapshotで文字列のまま往復する", async () => {
  const file = await fileAdapter();
  const collaborative = new CollaborativeFileStorageAdapter(file, new MemoryFiles(), "actual-dates");
  const data = { tasks: [{ id: "a", actualStartDate: "2026-12-01", actualEndDate: "2026-12-03" }] };
  for (const adapter of [file, collaborative]) {
    await adapter.saveProject("actual", "実績日付", data);
    assert.deepEqual(await adapter.loadProject("actual"), data);
  }
  await collaborative.writeSnapshot({ projectId: "actual", snapshotId: "actual-snapshot", schemaVersion: 1, syncGeneration: 0,
    revision: {}, appliedOperationIds: [], createdAt: "2026-12-01T00:00:00.000Z", data });
  assert.deepEqual(await collaborative.loadProject("actual"), data);
});

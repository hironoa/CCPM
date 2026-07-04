import assert from "node:assert/strict";
import test from "node:test";
import {
  createDirectoryHandleStore,
  type HandleDatabase,
} from "./handle-store.ts";

class MemoryHandleDatabase implements HandleDatabase {
  value: FileSystemDirectoryHandle | null = null;

  async get() {
    return this.value;
  }

  async set(handle: FileSystemDirectoryHandle) {
    this.value = handle;
  }

  async delete() {
    this.value = null;
  }
}

const fakeHandle = { name: "workspace" } as FileSystemDirectoryHandle;

test("ディレクトリハンドルを保存・復元・削除する", async () => {
  const database = new MemoryHandleDatabase();
  const store = createDirectoryHandleStore(database);

  await store.save(fakeHandle);
  assert.equal(await store.load(), fakeHandle);
  await store.clear();
  assert.equal(await store.load(), null);
});

test("IndexedDBの読み込み失敗は未接続として扱う", async () => {
  const database: HandleDatabase = {
    get: async () => {
      throw new Error("database unavailable");
    },
    set: async () => undefined,
    delete: async () => undefined,
  };

  assert.equal(await createDirectoryHandleStore(database).load(), null);
});

const DATABASE_NAME = "ccpm-storage";
const STORE_NAME = "handles";
const WORKSPACE_DIRECTORY_KEY = "workspace-directory";

export interface HandleDatabase {
  get(): Promise<FileSystemDirectoryHandle | null>;
  set(handle: FileSystemDirectoryHandle): Promise<void>;
  delete(): Promise<void>;
}

export interface DirectoryHandleStore {
  load(): Promise<FileSystemDirectoryHandle | null>;
  save(handle: FileSystemDirectoryHandle): Promise<void>;
  clear(): Promise<void>;
}

const openDatabase = (): Promise<IDBDatabase> =>
  new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE_NAME)) {
        request.result.createObjectStore(STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

const runRequest = <T>(
  mode: IDBTransactionMode,
  operation: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> =>
  openDatabase().then(
    (database) =>
      new Promise<T>((resolve, reject) => {
        const transaction = database.transaction(STORE_NAME, mode);
        const request = operation(transaction.objectStore(STORE_NAME));
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
        transaction.oncomplete = () => database.close();
        transaction.onerror = () => {
          database.close();
          reject(transaction.error);
        };
      }),
  );

const browserDatabase: HandleDatabase = {
  get: async () => {
    if (typeof indexedDB === "undefined") return null;
    return (
      (await runRequest(
        "readonly",
        (store) => store.get(WORKSPACE_DIRECTORY_KEY),
      )) || null
    );
  },
  set: async (handle) => {
    if (typeof indexedDB === "undefined") return;
    await runRequest("readwrite", (store) =>
      store.put(handle, WORKSPACE_DIRECTORY_KEY),
    );
  },
  delete: async () => {
    if (typeof indexedDB === "undefined") return;
    await runRequest("readwrite", (store) =>
      store.delete(WORKSPACE_DIRECTORY_KEY),
    );
  },
};

export const createDirectoryHandleStore = (
  database: HandleDatabase = browserDatabase,
): DirectoryHandleStore => ({
  load: async () => {
    try {
      return await database.get();
    } catch {
      return null;
    }
  },
  save: (handle) => database.set(handle),
  clear: () => database.delete(),
});

export const directoryHandleStore = createDirectoryHandleStore();

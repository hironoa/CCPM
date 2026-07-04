import type { PersistenceAdapter } from "./types.ts";
import { LocalStorageAdapter } from "./local-adapter.ts";
import { FileStorageAdapter } from "./file-adapter.ts";
import {
  CollaborativeFileStorageAdapter,
  DirectoryCollaborationFileStore,
} from "./collaborative-file-adapter.ts";
import type { CollaborativePersistenceAdapter } from "./collaborative-types.ts";
import { getOrCreateDeviceId } from "../preferences.ts";
export { isCollaborativeAdapter } from "./collaborative-types.ts";

export const collaborationFeatureEnabled =
  process.env.NEXT_PUBLIC_SHARED_FOLDER_COLLABORATION !== "false";

interface StorageManagerOptions {
  adapters?: PersistenceAdapter[];
  collaborationEnabled?: boolean;
  createCollaborativeAdapter?: (
    adapter: PersistenceAdapter,
  ) => CollaborativePersistenceAdapter;
}

export class StorageManager {
  private activeAdapter!: PersistenceAdapter;
  public readonly adapters: PersistenceAdapter[];

  private readonly collaborationEnabled: boolean;
  private readonly createCollaborativeAdapter?: (
    adapter: PersistenceAdapter,
  ) => CollaborativePersistenceAdapter;

  constructor(options: StorageManagerOptions = {}) {
    this.adapters = options.adapters ?? [
      new LocalStorageAdapter(),
      new FileStorageAdapter(),
    ];
    this.collaborationEnabled =
      options.collaborationEnabled ?? collaborationFeatureEnabled;
    this.createCollaborativeAdapter = options.createCollaborativeAdapter;

    // デフォルトはローカルストレージ
    this.activeAdapter = this.adapters[0];
  }

  private activate(target: PersistenceAdapter): PersistenceAdapter {
    if (!this.collaborationEnabled || target.id !== "file") return target;
    if (this.createCollaborativeAdapter) {
      return this.createCollaborativeAdapter(target);
    }
    if (!(target instanceof FileStorageAdapter)) {
      throw new Error("共同編集アダプターを生成できません。");
    }
    const handle = target.getDirectoryHandle();
    if (!handle || typeof window === "undefined") {
      throw new Error("共有フォルダへ接続されていません。");
    }
    return new CollaborativeFileStorageAdapter(
      target,
      new DirectoryCollaborationFileStore(handle),
      getOrCreateDeviceId(localStorage),
    );
  }

  getAdapter(): PersistenceAdapter {
    return this.activeAdapter;
  }

  async setAdapter(adapterId: string): Promise<void> {
    const target = this.adapters.find(a => a.id === adapterId);
    if (!target) throw new Error(`Adapter ${adapterId} not found`);
    
    // アダプタにコネクト処理が必要な場合は実行する
    if (target.connect) {
      await target.connect();
    }
    
    if (target.isReady()) {
      this.activeAdapter = this.activate(target);
    } else {
      throw new Error(`Failed to activate adapter ${adapterId}`);
    }
  }

  async restoreAdapter(adapterId: string): Promise<boolean> {
    const target = this.adapters.find((adapter) => adapter.id === adapterId);
    if (!target?.restoreConnection) return false;
    const restored = await target.restoreConnection();
    if (!restored || !target.isReady()) return false;
    this.activeAdapter = this.activate(target);
    return true;
  }
  
  // Removed setFileAdapterNew


  getActiveAdapterId() {
    return this.activeAdapter.id;
  }
}

export const storageManager = new StorageManager();

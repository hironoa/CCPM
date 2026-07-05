import {
  projectChangesDirectory,
  scopeChangesDirectory,
  scopeHeadPath,
  scopeSegmentPath,
  snapshotDirectory,
  snapshotPath,
} from "../collaboration/file-layout.ts";
import { withDeviceLock } from "../collaboration/locks.ts";
import { mergeRevisions, revisionIncludes } from "../collaboration/revision.ts";
import { canCollectProjectLog, selectSnapshot } from "../collaboration/snapshots.ts";
import {
  executeMigration,
  planMigration,
  type MigrationPlan,
} from "../collaboration/migration.ts";
import type {
  CollaborationOperation,
  CollaborationScope,
  DeviceHead,
  ProjectSnapshot,
  RevisionVector,
} from "../collaboration/types.ts";
import type { CollaborativePersistenceAdapter } from "./collaborative-types";
import type { PersistenceAdapter, ProjectInfo } from "./types";

const MAX_SEGMENT_OPERATIONS = 100;
const MAX_SEGMENT_BYTES = 256 * 1024;

export interface CollaborationFileStore {
  read(path: string): Promise<string | null>;
  write(path: string, content: string): Promise<void>;
  list(prefix: string): Promise<string[]>;
  remove(path: string): Promise<void>;
}

type IterableDirectoryHandle = FileSystemDirectoryHandle & {
  values(): AsyncIterableIterator<FileSystemHandle>;
};

const parseJson = <T>(content: string | null): T | null => {
  if (!content) return null;
  try { return JSON.parse(content) as T; } catch { return null; }
};

export class DirectoryCollaborationFileStore implements CollaborationFileStore {
  private readonly root: FileSystemDirectoryHandle;

  constructor(root: FileSystemDirectoryHandle) {
    this.root = root;
  }

  private async directory(parts: string[], create: boolean) {
    let directory = this.root;
    for (const part of parts) directory = await directory.getDirectoryHandle(part, { create });
    return directory;
  }

  async read(path: string) {
    try {
      const parts = path.split("/");
      const fileName = parts.pop()!;
      const file = await (await this.directory(parts, false)).getFileHandle(fileName);
      return await (await file.getFile()).text();
    } catch { return null; }
  }

  async write(path: string, content: string) {
    const parts = path.split("/");
    const fileName = parts.pop()!;
    const file = await (await this.directory(parts, true)).getFileHandle(fileName, { create: true });
    const writable = await file.createWritable();
    await writable.write(content);
    await writable.close();
  }

  async list(prefix: string) {
    try {
      const directory = await this.directory(prefix.split("/").filter(Boolean), false);
      const paths: string[] = [];
      for await (const entry of (directory as IterableDirectoryHandle).values()) {
        if (entry.kind === "file") paths.push(`${prefix}/${entry.name}`);
      }
      return paths;
    } catch { return []; }
  }

  async remove(path: string) {
    const parts = path.split("/");
    const fileName = parts.pop()!;
    const directory = await this.directory(parts, false);
    await directory.removeEntry(fileName);
  }
}

export class CollaborativeFileStorageAdapter implements CollaborativePersistenceAdapter {
  readonly supportsCollaboration = true as const;
  readonly id = "file";
  readonly name = "共同編集フォルダ";
  readonly description = "端末別の変更ログで共有フォルダを安全に同期します。";

  private readonly base: PersistenceAdapter;
  private readonly files: CollaborationFileStore;
  private readonly deviceId: string;

  constructor(base: PersistenceAdapter, files: CollaborationFileStore, deviceId: string) {
    this.base = base;
    this.files = files;
    this.deviceId = deviceId;
  }

  connect = () => this.base.connect?.() ?? Promise.resolve();
  restoreConnection = () => this.base.restoreConnection?.() ?? Promise.resolve(false);
  isReady = () => this.base.isReady();
  getConnectedPath = () => this.base.getConnectedPath?.() ?? null;
  listProjects = (): Promise<ProjectInfo[]> => this.base.listProjects();
  loadProject = async (id: string) => {
    const snapshot = selectSnapshot(await this.listSnapshots(id), id, 2);
    return snapshot?.data ?? this.base.loadProject(id);
  };
  saveProject = (id: string, name: string, data: unknown) => this.base.saveProject(id, name, data);
  deleteProject = (id: string) => this.base.deleteProject(id);
  loadGlobalUsers = () => this.base.loadGlobalUsers();
  saveGlobalUsers = (users: unknown[]) => this.base.saveGlobalUsers(users);

  async listHeads(scope: CollaborationScope): Promise<DeviceHead[]> {
    const paths = await this.files.list(scopeChangesDirectory(scope));
    const heads = await Promise.all(
      paths.filter((path) => path.endsWith("_head.json")).map((path) => this.files.read(path)),
    );
    return heads
      .map((content) => parseJson<DeviceHead>(content))
      .filter((head): head is DeviceHead => head !== null);
  }

  async readOperations(scope: CollaborationScope, from: RevisionVector) {
    const paths = (await this.files.list(scopeChangesDirectory(scope)))
      .filter((path) => /_\d{6}\.json$/.test(path))
      .sort();
    const batches = await Promise.all(paths.map((path) => this.files.read(path)));
    const seen = new Set<string>();
    return batches.flatMap((content) => {
      const operations = parseJson<CollaborationOperation[]>(content);
      if (!Array.isArray(operations)) return [];
      return operations.filter((operation) => {
        if (!operation?.operationId || seen.has(operation.operationId)) return false;
        seen.add(operation.operationId);
        return operation.deviceSequence > (from[operation.deviceId] ?? 0);
      });
    });
  }

  async appendOperations(scope: CollaborationScope, operations: CollaborationOperation[]) {
    return withDeviceLock(`ccpm:${scopeHeadPath(scope, this.deviceId)}`, async () => {
      const headPath = scopeHeadPath(scope, this.deviceId);
      const previous = parseJson<DeviceHead>(await this.files.read(headPath));
      const ordered = [...operations]
        .filter((operation) => operation.deviceId === this.deviceId)
        .sort((left, right) => left.deviceSequence - right.deviceSequence);
      if (ordered.length === 0) {
        if (previous) return previous;
        throw new Error("No operations for this device");
      }
      if (previous && ordered[0].deviceSequence <= previous.deviceSequence) {
        const fresh = ordered.filter((operation) => operation.deviceSequence > previous.deviceSequence);
        if (fresh.length === 0) return previous;
        ordered.splice(0, ordered.length, ...fresh);
      }

      let segment = previous?.segment ?? 1;
      let segmentOperations = parseJson<CollaborationOperation[]>(
        await this.files.read(scopeSegmentPath(scope, this.deviceId, segment)),
      ) ?? [];
      for (const operation of ordered) {
        const candidate = [...segmentOperations, operation];
        if (
          segmentOperations.length > 0 &&
          (candidate.length > MAX_SEGMENT_OPERATIONS ||
            new TextEncoder().encode(JSON.stringify(candidate)).byteLength > MAX_SEGMENT_BYTES)
        ) {
          segment += 1;
          segmentOperations = [];
        }
        segmentOperations.push(operation);
        await this.files.write(
          scopeSegmentPath(scope, this.deviceId, segment),
          JSON.stringify(segmentOperations),
        );
      }
      const last = ordered.at(-1)!;
      const head: DeviceHead = {
        deviceId: this.deviceId,
        deviceSequence: last.deviceSequence,
        revision: mergeRevisions(previous?.revision ?? {}, last.baseRevision, {
          [this.deviceId]: last.deviceSequence,
        }),
        segment,
        operationCount: segmentOperations.length,
        updatedAt: last.createdAt,
      };
      if (previous && head.deviceSequence < previous.deviceSequence) {
        throw new Error("Device head sequence cannot decrease");
      }
      await this.files.write(headPath, JSON.stringify(head));
      return head;
    });
  }

  async listSnapshots(projectId: string) {
    const contents = await Promise.all(
      (await this.files.list(snapshotDirectory(projectId))).map((path) => this.files.read(path)),
    );
    return contents
      .map((content) => parseJson<ProjectSnapshot>(content))
      .filter((snapshot): snapshot is ProjectSnapshot => snapshot !== null);
  }

  writeSnapshot(snapshot: ProjectSnapshot) {
    return this.files.write(
      snapshotPath(snapshot.projectId, snapshot.snapshotId),
      JSON.stringify(snapshot),
    );
  }

  async pruneSnapshots(projectId: string, keep: number) {
    const snapshots = await this.listSnapshots(projectId);
    const obsolete = [...snapshots]
      .sort(
        (left, right) =>
          right.syncGeneration - left.syncGeneration ||
          right.createdAt.localeCompare(left.createdAt) ||
          left.snapshotId.localeCompare(right.snapshotId),
      )
      .slice(Math.max(0, keep));
    for (const snapshot of obsolete.slice(0, 10)) {
      await this.files.remove(snapshotPath(projectId, snapshot.snapshotId));
    }
    return Math.min(obsolete.length, 10);
  }

  async getSyncGeneration(projectId: string) {
    const snapshots = await this.listSnapshots(projectId);
    return Math.max(0, ...snapshots.map((snapshot) => snapshot.syncGeneration));
  }

  async collectProjectLogs(
    projectId: string,
    input: { hasLocalPendingOutbox: boolean; now: Date },
  ) {
    if (input.hasLocalPendingOutbox) return 0;
    const snapshots = (await this.listSnapshots(projectId)).filter(
      (snapshot) => snapshot.schemaVersion === 2,
    );
    const paths = (await this.files.list(projectChangesDirectory(projectId)))
      .filter((path) => /_\d{6}\.json$/.test(path))
      .sort();
    const collectible: string[] = [];
    for (const path of paths) {
      const operations = parseJson<CollaborationOperation[]>(await this.files.read(path));
      if (!Array.isArray(operations) || operations.length === 0) continue;
      const includedSnapshots = snapshots.filter((snapshot) =>
        operations.every((operation) =>
          revisionIncludes(snapshot.revision, {
            [operation.deviceId]: operation.deviceSequence,
          }),
        ),
      );
      const latestTimestamp = Math.max(
        ...operations.map((operation) => new Date(operation.createdAt).getTime()),
      );
      const ageDays = (input.now.getTime() - latestTimestamp) / 86400000;
      if (canCollectProjectLog({
        includedByVerifiedSnapshot: includedSnapshots.length >= 1,
        reproducedByNewerSnapshot: includedSnapshots.length >= 2,
        ageDays,
        hasLocalPendingOutbox: input.hasLocalPendingOutbox,
      })) {
        collectible.push(path);
      }
    }
    for (const path of collectible.slice(0, 10)) await this.files.remove(path);
    return Math.min(collectible.length, 10);
  }

  async planLegacyMigration(projectId: string): Promise<MigrationPlan | null> {
    if ((await this.listSnapshots(projectId)).length > 0) return null;
    const [data, projects, globalUsers] = await Promise.all([
      this.base.loadProject(projectId),
      this.base.listProjects(),
      this.base.loadGlobalUsers(),
    ]);
    if (!data) return null;
    const project = projects.find((item) => item.id === projectId);
    return planMigration({
      projectId,
      projectName: project?.name ?? projectId,
      globalUsers,
      data: {
        ...data,
        tasks: Array.isArray(data.tasks) ? data.tasks : [],
        resources: Array.isArray(data.resources) ? data.resources : [],
      },
    });
  }

  executeLegacyMigration(plan: MigrationPlan) {
    return executeMigration(plan, this.files);
  }
}

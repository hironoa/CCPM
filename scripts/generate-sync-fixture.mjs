import { mkdir, rm, writeFile, readFile, readdir } from 'node:fs/promises';
import { performance } from 'node:perf_hooks';
import path from 'node:path';
import { applyOperations } from '../lib/collaboration/merge.ts';
import { selectSnapshot } from '../lib/collaboration/snapshots.ts';

const options = Object.fromEntries(process.argv.slice(2).map((arg) => {
  const [key, value] = arg.replace(/^--/, '').split('=');
  return [key, value];
}));
const devices = Number(options.devices ?? 10);
const active = Number(options.active ?? 5);
const operations = Number(options.operations ?? 100);
const seed = Number(options.seed ?? 20260702);
const output = options.output ?? '/tmp/ccpm-sync-fixture';
let randomState = seed >>> 0;
const random = () => ((randomState = (1664525 * randomState + 1013904223) >>> 0) / 2 ** 32);

await rm(output, { recursive: true, force: true });
const changes = path.join(output, 'changes', 'project_p1');
const snapshots = path.join(output, 'snapshots', 'project_p1');
await mkdir(changes, { recursive: true });
await mkdir(snapshots, { recursive: true });

for (let deviceIndex = 1; deviceIndex <= devices; deviceIndex += 1) {
  const deviceId = `device-${String(deviceIndex).padStart(2, '0')}`;
  const batch = Array.from({ length: operations }, (_, index) => ({
    operationId: `${deviceId}-op-${index + 1}`,
    scope: { kind: 'project', projectId: 'p1' }, actorId: `user-${deviceIndex}`,
    deviceId, deviceSequence: index + 1, baseRevision: { [deviceId]: index },
    entityType: 'task', entityId: `task-${Math.floor(random() * Math.max(active, 1)) + 1}`,
    action: index === operations - 1 && deviceIndex === devices ? 'delete' : 'update',
    changes: { progress: Math.floor(random() * 101) }, createdAt: new Date(2026, 6, 2, 9, 0, index).toISOString(),
  }));
  await writeFile(path.join(changes, `${deviceId}_000001.json`), JSON.stringify(batch));
  await writeFile(path.join(changes, `${deviceId}_head.json`), JSON.stringify({
    deviceId, deviceSequence: operations, revision: { [deviceId]: operations },
    segment: 1, operationCount: operations, updatedAt: batch.at(-1).createdAt,
  }));
}
await writeFile(path.join(changes, 'device-broken_000001.json'), '{broken');
await writeFile(path.join(changes, 'device-empty_000001.json'), '[]');
await writeFile(path.join(snapshots, 'partial-a.json'), JSON.stringify({ snapshotId: 'partial-a', projectId: 'p1', schemaVersion: 2, revision: { 'device-01': operations }, appliedOperationIds: [], data: {} }));
await writeFile(path.join(snapshots, 'partial-b.json'), JSON.stringify({ snapshotId: 'partial-b', projectId: 'p1', schemaVersion: 2, revision: { 'device-02': operations }, appliedOperationIds: [], data: {} }));

const samples = [];
for (let run = 0; run < 100; run += 1) {
  const started = performance.now();
  const files = (await readdir(changes)).filter((name) => /_\d{6}\.json$/.test(name));
  const seen = new Set();
  const loadedOperations = [];
  for (const file of files) {
    try {
      const batch = JSON.parse(await readFile(path.join(changes, file), 'utf8'));
      for (const item of batch) {
        if (!seen.has(item.operationId)) loadedOperations.push(item);
        seen.add(item.operationId);
      }
    } catch { /* corrupt segments are quarantined */ }
  }
  applyOperations({ task: {} }, loadedOperations);
  const snapshotCandidates = await Promise.all(
    (await readdir(snapshots)).map(async (file) => JSON.parse(await readFile(path.join(snapshots, file), 'utf8'))),
  );
  selectSnapshot(snapshotCandidates, 'p1', 2);
  samples.push(performance.now() - started);
}
samples.sort((a, b) => a - b);
const percentile = (ratio) => samples[Math.min(samples.length - 1, Math.floor(samples.length * ratio))];
const result = { output, devices, active, operationsPerDevice: operations, totalOperations: devices * operations, seed,
  benchmark: 'read+deduplicate+merge+snapshot-selection',
  milliseconds: { p50: percentile(0.5), p95: percentile(0.95), max: samples.at(-1) } };
console.log(JSON.stringify(result, null, 2));

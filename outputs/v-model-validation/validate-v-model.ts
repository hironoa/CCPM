import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { calculateSchedule } from "../../lib/scheduling/cpm.ts";
import { calculateProjectBufferHours } from "../../lib/scheduling/buffers.ts";
import { levelResources } from "../../lib/scheduling/levelResources.ts";
import type { BufferConfig, Resource, Task } from "../../lib/types.ts";
import type { ScheduleInput } from "../../lib/scheduling/types.ts";

const outputPath = new URL("./v-model-backup.json", import.meta.url);
// 正午UTCならJSTとLAのどちらでも2026-09-07（月）の業務日に収まる。
const serializedStart = new Date("2026-09-06T15:00:00.000Z");
const bufferConfig: BufferConfig = {
  type: "ratio", ratio: 50, hours: 0, endDate: null,
  feedingBufferRatio: 50, feedingBufferMode: "task",
};

type Variant = "ample" | "constrained" | "serial";
const task = (id: string, name: string, predecessors: string[] = [], duration = 8, resourceId?: string): Task => ({
  id, name, duration, status: "todo", type: "regular", predecessors,
  progress: 0, ...(resourceId ? { resourceId } : {}),
});

const graph = (resources: Resource[], variant: Variant): Task[] => {
  const role = (index: number) => resources[index % resources.length]?.id;
  const resource = (index: number) => variant === "serial" ? resources[0].id : role(index);
  return [
    task("REQ-01", "要求定義：業務要求", [], 8, resource(0)), task("REQ-02", "要求定義：画面要求", [], 8, resource(1)),
    task("REQ-03", "要求定義：受入条件", [], 8, resource(2)),
    task("SYS-DES", "システム設計", ["REQ-01", "REQ-02"], 16, resource(3)),
    task("ARCH-01", "ソフトウェアアーキテクチャ設計", ["SYS-DES"], 16, resource(4)),
    task("DES-UI", "コンポーネント詳細設計：UI", ["ARCH-01"], 24, resource(5)),
    task("DES-API", "コンポーネント詳細設計：API", ["ARCH-01"], 8, resource(0)),
    task("TEST-DES-UI", "単体テスト設計：UI", ["DES-UI"], 8, resource(1)),
    task("TEST-DES-API", "単体テスト設計：API", ["DES-API"], 8, resource(2)),
    task("IMP-UI", "コンポーネント実装：UI", ["DES-UI"], 24, resource(3)),
    task("IMP-API", "コンポーネント実装：API", ["DES-API"], 8, resource(4)),
    task("UNIT-UI", "単体テスト実行：UI", ["IMP-UI", "TEST-DES-UI"], 8, resource(5)),
    task("UNIT-API", "単体テスト実行：API", ["IMP-API", "TEST-DES-API"], 8, resource(0)),
    task("INT-DES", "結合テスト設計", ["ARCH-01", "DES-UI", "DES-API"], 16, resource(1)),
    task("INT-IMP", "結合実装", ["INT-DES", "IMP-UI", "IMP-API"], 16, resource(2)),
    task("INT-TEST", "結合テスト実行", ["INT-IMP", "UNIT-UI", "UNIT-API"], 8, resource(3)),
    task("SYS-TEST-DES", "システムテスト設計", ["SYS-DES"], 8, resource(4)),
    task("SYS-TEST", "システムテスト実行", ["INT-TEST", "SYS-TEST-DES"], 16, resource(5)),
    task("ACC-PLAN", "受入テスト計画", ["REQ-03"], 8, resource(0)),
    task("ACC-TEST-DES", "受入テスト設計", ["ACC-PLAN"], 8, resource(1)),
    task("ACC-TEST", "受入テスト実行", ["SYS-TEST", "ACC-TEST-DES"], 8, resource(2)),
    task("RELEASE", "リリース判定", ["ACC-TEST"], 8, resource(3)),
  ];
};

const makeResources = (variant: Variant): Resource[] => {
  const count = variant === "ample" ? 6 : variant === "constrained" ? 2 : 1;
  return Array.from({ length: count }, (_, i) => ({ id: `resource-${i + 1}`, name: `Resource ${i + 1}`, capacity: 8 }));
};

const makeBackup = () => ({
  format: "ccpm-backup", version: 1, exportedAt: new Date().toISOString(), includesHistory: false,
  globalUsers: [], projects: (["ample", "constrained", "serial"] as Variant[]).map((variant) => ({
    id: `v-model-${variant}`, name: `Vモデル検証（${variant}）`, data: {
      tasks: graph(makeResources(variant), variant), resources: makeResources(variant), dailyLogs: [],
      taskStatusLogs: [], dailyScrumRecords: {}, feverHistory: [],
      feverZones: { startRed: 10, startYellow: 5, endRed: 80, endYellow: 60 }, bufferConfig,
      projectStartDate: serializedStart.toISOString(), workingHoursPerDay: 8,
    },
  })),
});

const loadBackup = () => JSON.parse(readFileSync(outputPath, "utf8"));

const validate = (raw: ReturnType<typeof makeBackup>) => {
  for (const entry of raw.projects) {
    const resources = entry.data.resources as Resource[];
    const input: ScheduleInput = { ...entry.data, projectStartDate: new Date(2026, 8, 7) };
    input.tasks = calculateSchedule(input);
    input.tasks = levelResources(input);
    const scheduled = calculateSchedule(input);
    const byId = new Map(scheduled.map((item) => [item.id, item]));
    const predecessors = (item: Task) => [...item.predecessors, ...(item.resourcePredecessors ?? [])];
    const longest = new Map<string, number>();
    const visit = (id: string, visiting = new Set<string>()): number => {
      if (longest.has(id)) return longest.get(id)!;
      assert.ok(!visiting.has(id), `${entry.id}: oracle cycle at ${id}`);
      const item = byId.get(id)!;
      const next = new Set(visiting).add(id);
      const value = item.duration + Math.max(0, ...predecessors(item).map((pred) => visit(pred, next)));
      longest.set(id, value);
      return value;
    };
    for (const item of scheduled) visit(item.id);
    const regular = scheduled.filter((item) => item.type === "regular");
    const oracle = Math.max(...regular.map((item) => longest.get(item.id) ?? 0));
    const chain = regular.filter((item) => item.isCritical);
    assert.equal(chain.reduce((sum, item) => sum + item.duration, 0), oracle, `${entry.id}: CC duration`);
    assert.equal(Math.max(...chain.map((item) => item.earlyFinish!.getTime())), Math.max(...regular.map((item) => item.earlyFinish!.getTime())), `${entry.id}: CC finish`);
    const chainIds = new Set(chain.map((item) => item.id));
    const terminal = chain.find((item) => !chain.some((candidate) => candidate.drivingPredecessorId === item.id));
    assert.ok(terminal, `${entry.id}: CC terminal`);
    const walked = new Set<string>();
    for (let item: Task | undefined = terminal; item && !walked.has(item.id);) {
      walked.add(item.id);
      item = item.drivingPredecessorId ? byId.get(item.drivingPredecessorId) : undefined;
    }
    assert.deepEqual(walked, chainIds, `${entry.id}: CC path`);
    const bufferHours = calculateProjectBufferHours(scheduled, bufferConfig, 8, input.projectStartDate);
    assert.equal(bufferHours, oracle * 0.5, `${entry.id}: PB calculation`);
    for (const resource of resources) {
      const assigned = regular.filter((item) => item.resourceId === resource.id).sort((a, b) => a.earlyStart!.getTime() - b.earlyStart!.getTime());
      for (let i = 1; i < assigned.length; i++) assert.ok(assigned[i - 1].earlyFinish!.getTime() <= assigned[i].earlyStart!.getTime(), `${entry.id}: overlap on ${resource.id}`);
    }
    console.log(`${entry.id}: tasks=${regular.length}, resources=${resources.length}, oracle=${oracle}h, PB=${bufferHours}h, cc=${chain.length} tasks, terminal=${terminal.id}`);
    assert.ok(byId.size === regular.length);
  }
};

if (process.argv.includes("--write")) {
  writeFileSync(outputPath, `${JSON.stringify(makeBackup(), null, 2)}\n`);
}
const backup = loadBackup();
validate(backup);

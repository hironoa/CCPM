/**
 * スケジュール計算のゴールデンマスター用シナリオ定義。
 *
 * C-2（スケジュール計算の `lib/scheduling/` への切り出し）で振る舞いが変わっていないことを
 * 確認するための土台。期待値は理論値ではなく「現在の実装が実際に出力する値」を固定する。
 * 目的は正しさの証明ではなく、移設によって結果が動いていないことの検出である。
 *
 * 検証は必ず `useStore` を通して行う。store.ts の内部関数を直接呼ぶと、コードが
 * `lib/scheduling/` へ移動するたびにテスト自身を書き換えることになり、安全網として
 * 機能しなくなる。観測点は移設の前後で変わらないものでなければならない。
 */
import { useStore } from "../store.ts";
import type { Resource, Task } from "../store.ts";

/**
 * スケジュール計算はローカル時刻で日付を組み立てるため、結果はタイムゾーンに依存する。
 * 固定しないと実行環境ごとに期待値が変わってしまうので、シナリオごとに明示して走らせる。
 *
 * AGENTS.md が JST と負のUTCオフセットの両方での確認を求めているため、両方を対象にする。
 */
export const timeZones = ["Asia/Tokyo", "America/Los_Angeles"] as const;
export type TimeZone = (typeof timeZones)[number];

const task = (overrides: Partial<Task> & Pick<Task, "id">): Task => ({
  name: overrides.id,
  duration: 8,
  status: "todo",
  type: "regular",
  predecessors: [],
  progress: 0,
  ...overrides,
});

const resource = (id: string, capacity = 8): Resource => ({
  id,
  name: id,
  capacity,
});

export interface Scenario {
  name: string;
  tasks: Task[];
  resources: Resource[];
  /** 年・月（0始まり）・日。TZを切り替えてから Date を組み立てる必要があるため数値で持つ */
  projectStart: [number, number, number];
  workingHoursPerDay?: number;
  /** 合流バッファの自動配置まで含めて固定したい場合に true */
  placeFeedingBuffers?: boolean;
}

export const scenarios: Scenario[] = [
  {
    name: "直列3タスク・担当者1人",
    tasks: [
      task({ id: "t1", resourceId: "r1" }),
      task({ id: "t2", resourceId: "r1", predecessors: ["t1"] }),
      task({ id: "t3", resourceId: "r1", predecessors: ["t2"] }),
    ],
    resources: [resource("r1")],
    projectStart: [2026, 0, 5],
  },
  {
    name: "並列2タスク・担当者2人",
    tasks: [
      task({ id: "t1", resourceId: "r1" }),
      task({ id: "t2", resourceId: "r2" }),
    ],
    resources: [resource("r1"), resource("r2")],
    projectStart: [2026, 0, 5],
  },
  {
    name: "並列2タスク・担当者1人",
    tasks: [
      task({ id: "t1", resourceId: "r1" }),
      task({ id: "t2", resourceId: "r1" }),
    ],
    resources: [resource("r1")],
    projectStart: [2026, 0, 5],
  },
  {
    name: "2本の枝が1タスクへ合流",
    tasks: [
      task({ id: "root", resourceId: "r1" }),
      task({ id: "left1", resourceId: "r1", predecessors: ["root"], duration: 24 }),
      task({ id: "left2", resourceId: "r1", predecessors: ["left1"], duration: 16 }),
      task({ id: "right1", resourceId: "r2", predecessors: ["root"], duration: 8 }),
      task({
        id: "merge",
        resourceId: "r2",
        predecessors: ["left2", "right1"],
        duration: 8,
      }),
    ],
    resources: [resource("r1"), resource("r2")],
    projectStart: [2026, 0, 5],
    placeFeedingBuffers: true,
  },
  {
    name: "週末と祝日をまたぐ",
    // 2026-01-09 は金曜。長い工数を積んで土日と成人の日（1/12）を越えさせる
    tasks: [
      task({ id: "t1", resourceId: "r1", duration: 40 }),
      task({ id: "t2", resourceId: "r1", predecessors: ["t1"], duration: 16 }),
    ],
    resources: [resource("r1")],
    projectStart: [2026, 0, 9],
  },
  {
    name: "担当者未設定を含む",
    tasks: [
      task({ id: "assigned1", resourceId: "r1" }),
      task({ id: "assigned2", resourceId: "r1" }),
      task({ id: "unassigned1" }),
      task({ id: "unassigned2" }),
    ],
    resources: [resource("r1")],
    projectStart: [2026, 0, 5],
  },
];

/** 差分が読めるよう、Date は ISO 文字列へ、未定義は null へ正規化する */
const iso = (value: Date | undefined | null): string | null =>
  value instanceof Date && !Number.isNaN(value.getTime())
    ? value.toISOString()
    : null;

export interface TaskSnapshot {
  id: string;
  type: string;
  duration: number;
  predecessors: string[];
  resourcePredecessors: string[];
  earlyStart: string | null;
  earlyFinish: string | null;
  lateStart: string | null;
  lateFinish: string | null;
  slack: number | null;
  isCritical: boolean;
  manualStartDate: string | null;
  manualEndDate: string | null;
}

/**
 * バッファタスクは `crypto.randomUUID` でIDが振られるため、実行のたびに変わる。
 * そのまま固定すると必ず落ちるので、入力に無かったタスクは内容から決まる安定した
 * ラベルへ置き換える。予期しないIDの揺れを見逃さないよう、ラベルには種別・工数・
 * 先行タスクを含める。
 */
const buildIdMap = (inputIds: Set<string>, tasks: Task[]): Map<string, string> => {
  const idMap = new Map<string, string>();
  inputIds.forEach((id) => idMap.set(id, id));

  const generated = tasks.filter((t) => !inputIds.has(t.id));
  const labelSource = (t: Task) =>
    [
      t.type,
      t.duration,
      (t.predecessors ?? [])
        .map((p) => (inputIds.has(p) ? p : "?"))
        .sort()
        .join("+"),
    ].join("|");

  generated
    .slice()
    .sort((a, b) => labelSource(a).localeCompare(labelSource(b)))
    .forEach((t, index) => {
      idMap.set(t.id, `${t.type}#${index}:${labelSource(t)}`);
    });

  return idMap;
};

const snapshotTasks = (
  inputIds: Set<string>,
  tasks: Task[],
): TaskSnapshot[] => {
  const idMap = buildIdMap(inputIds, tasks);
  const mapId = (id: string) => idMap.get(id) ?? `未知:${id}`;

  return tasks
    .map((t) => ({
      id: mapId(t.id),
      type: t.type,
      duration: t.duration,
      predecessors: (t.predecessors ?? []).map(mapId).sort(),
      resourcePredecessors: (t.resourcePredecessors ?? []).map(mapId).sort(),
      earlyStart: iso(t.earlyStart),
      earlyFinish: iso(t.earlyFinish),
      lateStart: iso(t.lateStart),
      lateFinish: iso(t.lateFinish),
      slack: t.slack ?? null,
      isCritical: Boolean(t.isCritical),
      manualStartDate: iso(t.manualStartDate),
      manualEndDate: iso(t.manualEndDate),
    }))
    // 生成されたバッファの並び順に左右されないよう、IDで安定ソートする
    .sort((a, b) => a.id.localeCompare(b.id));
};

/**
 * シナリオを1件実行してスナップショットを返す。
 *
 * `autoSchedule` は最後に `saveData` を呼ぶため、テストでは差し替えて副作用を止める。
 */
export const runScenario = (
  scenario: Scenario,
  timeZone: TimeZone,
): TaskSnapshot[] => {
  process.env.TZ = timeZone;

  const [year, month, day] = scenario.projectStart;
  useStore.setState({
    tasks: scenario.tasks.map((t) => ({ ...t })),
    resources: scenario.resources.map((r) => ({ ...r })),
    versions: [],
    projectStartDate: new Date(year, month, day),
    workingHoursPerDay: scenario.workingHoursPerDay ?? 8,
    saveData: async () => undefined,
    saveUserPreferences: () => undefined,
  });

  useStore.getState().autoSchedule();
  if (scenario.placeFeedingBuffers) {
    useStore.getState().autoPlaceFeedingBuffers();
  }
  useStore.getState().recalculateSchedule(useStore.getState().projectStartDate);

  const inputIds = new Set(scenario.tasks.map((t) => t.id));
  return snapshotTasks(inputIds, useStore.getState().tasks);
};

export const snapshotKey = (scenario: Scenario, timeZone: TimeZone): string =>
  `${timeZone} / ${scenario.name}`;

/** 全シナリオ × 全タイムゾーンのスナップショットを作る */
export const captureAll = (): Record<string, TaskSnapshot[]> => {
  const captured: Record<string, TaskSnapshot[]> = {};
  for (const timeZone of timeZones) {
    for (const scenario of scenarios) {
      captured[snapshotKey(scenario, timeZone)] = runScenario(scenario, timeZone);
    }
  }
  return captured;
};

import { getTaskPredecessorIds, type Task } from "../types.ts";

/** 不可能な経路を日程として扱わない。入力を更新する前にも同じ検証を使う。 */
export const assertAcyclicDependencies = (tasks: Task[]): void => {
  const byId = new Map(tasks.map(task => [task.id, task]));
  const completed = new Set<string>();
  const path: string[] = [];
  const active = new Set<string>();
  const visit = (id: string) => {
    if (active.has(id)) {
      const cycle = [...path.slice(path.indexOf(id)), id];
      throw new Error(`先行関係が循環しています: ${cycle.map(key => byId.get(key)?.name || key).join(" → ")}`);
    }
    if (completed.has(id) || !byId.has(id)) return;
    active.add(id);
    path.push(id);
    getTaskPredecessorIds(byId.get(id)!).forEach(visit);
    path.pop();
    active.delete(id);
    completed.add(id);
  };
  tasks.forEach(task => visit(task.id));
};

const createHierarchy = (tasks: Task[]) => {
  const byId = new Map(tasks.map(task => [task.id, task]));
  const childrenByParent = new Map<string, string[]>();
  tasks.forEach(task => {
    if (!task.parentId || !byId.has(task.parentId)) return;
    childrenByParent.set(task.parentId, [...(childrenByParent.get(task.parentId) ?? []), task.id]);
  });
  const ancestorsOf = (id: string): string[] => {
    const ancestors: string[] = [];
    let parentId = byId.get(id)?.parentId;
    while (parentId && byId.has(parentId) && parentId !== id && !ancestors.includes(parentId)) {
      ancestors.push(parentId);
      parentId = byId.get(parentId)?.parentId;
    }
    return ancestors;
  };
  const leafCache = new Map<string, string[]>();
  const leavesOf = (id: string, path: string[] = []): string[] => {
    const cached = leafCache.get(id);
    if (cached) return cached;
    const children = childrenByParent.get(id);
    if (!children) return [id];
    if (path.includes(id)) return [];
    const leaves = children.flatMap(child => leavesOf(child, [...path, id]));
    leafCache.set(id, leaves);
    return leaves;
  };
  /** 親子（祖先・子孫）どうしの依存は、親の日程が子から決まるため成立しない。 */
  const isOwnHierarchy = (a: string, b: string) =>
    a === b || ancestorsOf(a).includes(b) || ancestorsOf(b).includes(a);
  return { byId, childrenByParent, ancestorsOf, leavesOf, isOwnHierarchy };
};

/**
 * 日程計算で使う論理先行を、子を持たないタスクどうしの関係に直す。
 *
 * 親タスクの日程は子の集計で、計算の途中では決まっていない。親をそのまま先行として
 * 読むと前回の計算結果を参照してしまい、計算のたびに日程が変わる。そこで
 * 「親が先行」は配下の全タスクの完了待ち、「親に付いた先行」は配下の全タスクの先行として扱う。
 * 祖先・子孫どうしの指定は無視する。資源都合の依存（resourcePredecessors）は含めない。
 */
export const resolveLeafPredecessors = (tasks: Task[]): Map<string, string[]> => {
  const { byId, childrenByParent, ancestorsOf, leavesOf, isOwnHierarchy } = createHierarchy(tasks);
  const resolved = new Map<string, string[]>();
  tasks.forEach(task => {
    if (childrenByParent.has(task.id)) return;
    const predecessors: string[] = [];
    [task.id, ...ancestorsOf(task.id)].forEach(ownerId => {
      byId.get(ownerId)!.predecessors.forEach(predecessorId => {
        if (!byId.has(predecessorId) || isOwnHierarchy(ownerId, predecessorId)) return;
        leavesOf(predecessorId).forEach(leafId => {
          if (leafId !== task.id && !predecessors.includes(leafId)) predecessors.push(leafId);
        });
      });
    });
    resolved.set(task.id, predecessors);
  });
  return resolved;
};

/**
 * 読み替え後（子を持たないタスクどうし）の先行関係に循環が無いことを確かめる。
 * 「Pの先行がQ」「Qの子の先行がPの子」のように、元の指定では循環していなくても
 * 読み替えると循環する組み合わせがあり、それは日程を決められない。
 */
export const assertAcyclicLeafDependencies = (tasks: Task[]): void => {
  const leafPredecessors = resolveLeafPredecessors(tasks);
  assertAcyclicDependencies(
    tasks
      .filter(task => leafPredecessors.has(task.id))
      .map(task => ({ ...task, predecessors: leafPredecessors.get(task.id)! })),
  );
};

/**
 * 先行の編集・取り込みの前に使う検証。循環に加えて、祖先・子孫どうしの先行指定も拒否する。
 * 階層変更で祖先・子孫どうしになった既存の指定まで止めないよう、calculateSchedule は
 * 循環だけを拒否し、祖先・子孫どうしの指定は無視する。
 */
export const assertSchedulableDependencies = (tasks: Task[]): void => {
  assertAcyclicDependencies(tasks);
  const { byId, isOwnHierarchy } = createHierarchy(tasks);
  tasks.forEach(task => {
    task.predecessors.forEach(predecessorId => {
      if (predecessorId !== task.id && byId.has(predecessorId) && isOwnHierarchy(task.id, predecessorId)) {
        throw new Error(`親子関係にあるタスクは先行に指定できません: ${byId.get(predecessorId)!.name} → ${task.name}`);
      }
    });
  });
  assertAcyclicLeafDependencies(tasks);
};


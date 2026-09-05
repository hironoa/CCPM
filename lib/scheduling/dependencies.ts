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

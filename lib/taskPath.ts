import type { Task } from "./types.ts";

type PathTask = Pick<Task, "id" | "name" | "parentId">;

const SEPARATOR = " › ";

/** 親タスクの名前を上から順に並べる。親が無ければ空。循環や欠けた親はそこで打ち切る。 */
export const getParentNames = (task: PathTask, tasks: readonly PathTask[]): string[] => {
  const names: string[] = [];
  const seen = new Set<string>([task.id]);
  let current = task.parentId;
  while (current && !seen.has(current)) {
    seen.add(current);
    const parent = tasks.find((item) => item.id === current);
    if (!parent) break;
    names.unshift(parent.name);
    current = parent.parentId;
  }
  return names;
};

/** 「画面A › 設計」のように親をたどれる形の親の部分。親が無ければ空文字。 */
export const getParentPath = (task: PathTask, tasks: readonly PathTask[]): string =>
  getParentNames(task, tasks).join(SEPARATOR);

/** 同じ名前の作業を見分けられるよう、親の名前を前に付けた作業名。 */
export const getTaskPathName = (task: PathTask, tasks: readonly PathTask[]): string =>
  [...getParentNames(task, tasks), task.name].join(SEPARATOR);

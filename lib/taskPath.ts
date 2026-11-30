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

/** 親が深いときは「最上位 › … › 直近の親」に縮める。どの作業かは最上位と直近の親で見分けられる。 */
const compactNames = (names: string[]): string[] =>
  names.length > 2 ? [names[0], "…", names[names.length - 1]] : names;

/** 画面に添える親の部分。親が3段以上なら途中を省く。親が無ければ空文字。 */
export const getShortParentPath = (task: PathTask, tasks: readonly PathTask[]): string =>
  compactNames(getParentNames(task, tasks)).join(SEPARATOR);

/** 画面の文章に入れる作業名。親が3段以上なら途中を省く。日報など全階層が要る所は getTaskPathName を使う。 */
export const getShortTaskPathName = (task: PathTask, tasks: readonly PathTask[]): string =>
  [...compactNames(getParentNames(task, tasks)), task.name].join(SEPARATOR);

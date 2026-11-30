'use client';

import { useStore, type Task } from "@/lib/store";
import { getParentPath, getShortParentPath } from "@/lib/taskPath";

/**
 * 作業名。親タスクがあれば作業名の上に小さく1行で添え、同じ名前の作業を見分けられるようにする。
 * 親が深いときは途中を省き、全階層はマウスを乗せると見られる。
 */
export function TaskLabel({ task }: { task: Pick<Task, "id" | "name" | "parentId"> }) {
  const tasks = useStore((state) => state.tasks);
  const path = getShortParentPath(task, tasks);
  return <>
    {path && <span className="block truncate text-xs font-normal text-slate-500" title={getParentPath(task, tasks)}>{path}</span>}
    {task.name}
  </>;
}

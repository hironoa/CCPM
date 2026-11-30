'use client';

import { useStore, type Task } from "@/lib/store";
import { getParentPath } from "@/lib/taskPath";

/** 作業名。親タスクがあれば前に小さく添え、同じ名前の作業を見分けられるようにする。 */
export function TaskLabel({ task }: { task: Pick<Task, "id" | "name" | "parentId"> }) {
  const tasks = useStore((state) => state.tasks);
  const path = getParentPath(task, tasks);
  return <>
    {path && <span className="mr-1 text-xs font-normal text-slate-500">{path} ›</span>}
    {task.name}
  </>;
}

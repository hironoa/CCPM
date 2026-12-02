'use client';

import { useStore, type Task } from "@/lib/store";
import { getParentNames } from "@/lib/taskPath";
import { cn } from "@/lib/utils";

/** 全階層を添える。固定枠だけ compact で上位側を省き、全体を title に残す。 */
export function TaskLabel({ task, compact = false, pathClassName, nameClassName, nearestClassName }: {
  task: Pick<Task, "id" | "name" | "parentId">;
  compact?: boolean;
  pathClassName?: string;
  nameClassName?: string;
  nearestClassName?: string;
}) {
  const tasks = useStore((state) => state.tasks);
  const names = getParentNames(task, tasks);
  const path = names.join(" › ");
  return <>
    {path && (compact ? (
      <span className={cn("block max-w-full truncate text-left text-xs font-normal text-slate-500", pathClassName)}
        style={{ direction: "rtl" }} title={path}>
        <bdi dir="ltr">{names.slice(0, -1).map((name, index) => <span key={index}>{name} › </span>)}<span className={cn("font-medium text-slate-700", nearestClassName)}>{names[names.length - 1]}</span></bdi>
      </span>
    ) : (
      <span className={cn("block max-w-full whitespace-normal text-xs font-normal text-slate-500 [overflow-wrap:anywhere]", pathClassName)} title={path}>
        {names.map((name, index) => <span key={index}
          className={cn("inline-block max-w-full whitespace-normal align-top", index === names.length - 1 && cn("font-medium text-slate-700", nearestClassName))}>
          {name}{index < names.length - 1 && <> ›&nbsp;</>}
        </span>)}
      </span>
    ))}
    <span className={cn("[overflow-wrap:anywhere]", nameClassName)}>{task.name}</span>
  </>;
}

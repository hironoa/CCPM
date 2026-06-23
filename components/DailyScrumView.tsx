"use client";
import { useStore, Task, Resource } from "@/lib/store";
import { MessageCircle, AlertCircle } from "lucide-react";
import { useMemo, useState } from "react";

export default function DailyScrumView() {
  const { tasks, resources, updateTask } = useStore();
  const [draggedTaskId, setDraggedTaskId] = useState<string | null>(null);

  const swimlanes = useMemo(() => {
    // Collect specific resource lanes
    return resources.map((r) => ({
      resource: r,
      tasks: tasks.filter(
        (t) =>
          t.resourceId === r.id &&
          t.type !== "project_buffer" &&
          t.type !== "feeding_buffer",
      ),
    }));
  }, [tasks, resources]);

  const unassignedTasks = useMemo(() => {
    return tasks.filter(
      (t) =>
        !t.resourceId &&
        (!t.type ||
          (t.type !== "project_buffer" && t.type !== "feeding_buffer")),
    );
  }, [tasks]);

  const handleDragStart = (e: React.DragEvent, taskId: string) => {
    e.dataTransfer.setData("taskId", taskId);
    setDraggedTaskId(taskId);
  };

  const handleDragEnd = () => {
    setDraggedTaskId(null);
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault(); // Necessary to allow dropping
  };

  const handleDrop = (
    e: React.DragEvent,
    status: "todo" | "in_progress" | "done",
    resourceId: string | undefined,
  ) => {
    e.preventDefault();
    const taskId = e.dataTransfer.getData("taskId");
    if (taskId) {
      updateTask(taskId, {
        status,
        resourceId,
        progress: status === "done" ? 100 : status === "todo" ? 0 : 50,
      });
    }
    setDraggedTaskId(null);
  };

  const handleAddWork = (task: Task, hours: number) => {
    const currentActual = task.actualDuration || 0;
    const currentRem =
      task.remainingDuration !== undefined
        ? task.remainingDuration
        : Math.max(0, task.duration - currentActual);

    updateTask(task.id, {
      actualDuration: currentActual + hours,
      remainingDuration: Math.max(0, currentRem - hours),
    });
  };

  const handleMarkDone = (task: Task) => {
    updateTask(task.id, {
      status: "done",
      remainingDuration: 0,
      progress: 100,
    });
  };

  const TaskCard = ({ task }: { task: Task }) => (
    <div
      draggable={true}
      onDragStart={(e) => handleDragStart(e, task.id)}
      onDragEnd={handleDragEnd}
      className={`bg-white border text-left border-slate-200 rounded-lg p-3 shadow-sm hover:shadow-md cursor-grab active:cursor-grabbing transition-transform select-none ${draggedTaskId === task.id ? "opacity-50 scale-95" : ""}`}
    >
      <div className="flex justify-between items-start mb-2">
        <h4 className="font-semibold text-sm text-slate-800 break-words leading-tight">
          {task.name}
        </h4>
        {task.isCritical && task.status !== "done" && (
          <span className="flex shrink-0 text-red-500 bg-red-50 px-1.5 py-0.5 rounded text-[10px] items-center font-bold uppercase ml-2">
            <AlertCircle className="w-3 h-3 mr-1" /> Critical
          </span>
        )}
      </div>

      <div className="mt-3 flex flex-col gap-2 border-t border-slate-100 pt-3">
        <div className="flex justify-between items-center">
          <span className="text-[10px] font-mono bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded">
            予定: {task.duration}h
          </span>
          <div className="flex gap-3 text-xs">
            <div className="flex items-center gap-1">
              <span className="text-slate-400 text-[10px]">実績:</span>
              <span className="font-mono text-slate-700">
                {task.actualDuration || 0}h
              </span>
            </div>
            <div className="flex items-center gap-1">
              <span className="text-slate-400 text-[10px]">残:</span>
              <span className="font-mono text-blue-600 font-medium">
                {task.remainingDuration !== undefined
                  ? task.remainingDuration
                  : Math.max(0, task.duration - (task.actualDuration || 0))}
                h
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex flex-col h-full bg-white select-none">
      <div className="flex-1 overflow-hidden flex gap-6 bg-slate-50/30 p-4 sm:p-6">
        {/* Unassigned Backlog (Left Pane) */}
        <div className="w-72 bg-slate-100 border border-slate-200 rounded-lg flex flex-col overflow-hidden shrink-0 shadow-inner">
          <div className="p-4 border-b border-slate-200 bg-slate-50 flex justify-between items-center z-10 shrink-0 shadow-sm">
            <div className="font-bold text-slate-700">未割り当て (Backlog)</div>
            <span className="bg-slate-200 text-slate-600 text-xs px-2 py-0.5 rounded-full">
              {unassignedTasks.length}
            </span>
          </div>
          <div
            className="flex-1 overflow-y-auto p-3 flex flex-col gap-2 relative bg-slate-100/50"
            onDragOver={handleDragOver}
            onDrop={(e) => handleDrop(e, "todo", undefined)}
          >
            {unassignedTasks.length === 0 ? (
              <div className="text-center p-8 text-slate-400 text-sm">
                未割り当てのタスクはありません
              </div>
            ) : (
              unassignedTasks.map((t) => <TaskCard key={t.id} task={t} />)
            )}
          </div>
        </div>

        {/* User Swimlanes (Right Pane) */}
        <div className="flex-1 overflow-auto bg-white border border-slate-200 rounded-lg shadow-sm flex flex-col min-w-0">
          <div className="grid grid-cols-[160px_1fr_1fr_1fr] bg-slate-50 border-b border-slate-200 sticky top-0 z-10 font-bold text-slate-700 text-sm shadow-sm">
            <div className="p-4 border-r border-slate-200">担当者</div>
            <div className="p-4 border-r border-slate-200">To Do (未着手)</div>
            <div className="p-4 border-r border-slate-200">
              In Progress (進行中)
            </div>
            <div className="p-4">Done (完了)</div>
          </div>

          <div className="overflow-y-auto flex-1 h-0">
            {swimlanes.map(({ resource, tasks: userTasks }) => (
              <div
                key={resource.id}
                className="grid grid-cols-[160px_1fr_1fr_1fr] border-b border-slate-100 min-h-[160px] group"
              >
                <div className="p-4 border-r border-slate-200 bg-slate-50/30 flex flex-col justify-center">
                  <div className="font-semibold text-slate-800">
                    {resource.name}
                  </div>
                  <div className="text-xs text-slate-500 mt-1">
                    {resource.role}
                  </div>
                </div>

                {(["todo", "in_progress", "done"] as const).map((status) => {
                  const columnTasks = userTasks.filter(
                    (t) => t.status === status,
                  );
                  return (
                    <div
                      key={status}
                      onDragOver={handleDragOver}
                      onDrop={(e) => handleDrop(e, status, resource.id)}
                      className="p-3 border-r border-slate-100 last:border-r-0 bg-white hover:bg-blue-50/30 transition-colors flex flex-col gap-2 relative"
                    >
                      {columnTasks.map((t) => (
                        <TaskCard key={t.id} task={t} />
                      ))}
                      {columnTasks.length === 0 && (
                        <div className="text-transparent group-hover:text-slate-300 text-xs font-medium text-center py-6 border-2 border-transparent border-dashed rounded-lg group-hover:border-slate-200 select-none transition-colors">
                          Drop Here
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            ))}
            {swimlanes.length === 0 && (
              <div className="flex-1 flex items-center justify-center text-slate-400 p-8">
                担当者が登録されていません。リソースビューで追加してください。
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

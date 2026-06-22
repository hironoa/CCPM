"use client";
import { useStore, Task, Resource } from "@/lib/store";
import { MessageCircle, Flame } from "lucide-react";
import { useMemo, useState } from "react";
import {
  DndContext,
  useDraggable,
  useDroppable,
  DragOverlay,
  closestCorners,
  PointerSensor,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import { CSS } from "@dnd-kit/utilities";

function DraggableTaskCard({ task }: { task: Task }) {
  const { attributes, listeners, setNodeRef, transform, isDragging } =
    useDraggable({
      id: task.id,
      data: { task },
    });

  const style = {
    transform: CSS.Translate.toString(transform),
    opacity: isDragging ? 0.4 : 1,
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      {...attributes}
      {...listeners}
      className={`bg-white border text-left border-slate-200 rounded-lg p-3 shadow-sm hover:shadow-md cursor-grab active:cursor-grabbing transition-shadow select-none ${task.isCritical ? "border-l-4 border-l-red-500" : "border-l-4 border-l-blue-500"}`}
    >
      <div className="flex justify-between items-start mb-2 gap-1">
        <h4 className="font-semibold text-sm text-slate-800 break-words leading-tight">
          {task.name}
        </h4>
        {task.isCritical && task.status !== "done" && (
          <span className="flex shrink-0 text-red-500 bg-red-50 px-1.5 py-0.5 rounded text-[10px] items-center font-bold uppercase ml-1">
            <Flame className="w-3 h-3 mr-1" /> CC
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
}

function TaskCardStatic({ task }: { task: Task }) {
  return (
    <div className={`bg-white border text-left border-slate-200 rounded-lg p-3 shadow-sm select-none ${task.isCritical ? "border-l-4 border-l-red-500" : "border-l-4 border-l-blue-500"}`}>
      <div className="flex justify-between items-start mb-2 gap-1">
        <h4 className="font-semibold text-sm text-slate-800 break-words leading-tight">
          {task.name}
        </h4>
        {task.isCritical && task.status !== "done" && (
          <span className="flex shrink-0 text-red-500 bg-red-50 px-1.5 py-0.5 rounded text-[10px] items-center font-bold uppercase ml-1">
            <Flame className="w-3 h-3 mr-1" /> CC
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
}

function DroppableColumn({
  id,
  children,
  className,
}: {
  id: string;
  children: React.ReactNode;
  className?: string;
}) {
  const { isOver, setNodeRef } = useDroppable({ id });
  return (
    <div
      ref={setNodeRef}
      className={`${className} ${isOver ? "bg-blue-50/50" : ""}`}
    >
      {children}
    </div>
  );
}

export default function DailyScrumView() {
  const { tasks, resources, updateTask } = useStore();
  const [activeTask, setActiveTask] = useState<Task | null>(null);

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: {
        distance: 2, // 2px movement required before dragging (prevent click issues)
      },
    }),
  );

  const parentIds = useMemo(() => {
    return new Set(tasks.map((t) => t.parentId).filter(Boolean));
  }, [tasks]);

  const leafTasks = useMemo(() => {
    return tasks.filter((t) => !parentIds.has(t.id));
  }, [tasks, parentIds]);

  const swimlanes = useMemo(() => {
    return resources.map((r) => ({
      resource: r,
      tasks: leafTasks.filter(
        (t) =>
          t.resourceId === r.id &&
          t.type !== "project_buffer" &&
          t.type !== "feeding_buffer",
      ),
    }));
  }, [leafTasks, resources]);

  const unassignedTasks = useMemo(() => {
    return leafTasks.filter(
      (t) =>
        !t.resourceId &&
        (!t.type ||
          (t.type !== "project_buffer" && t.type !== "feeding_buffer")),
    );
  }, [leafTasks]);

  const handleDragStart = (event: any) => {
    const { active } = event;
    const task = leafTasks.find((t) => t.id === active.id);
    if (task) setActiveTask(task);
  };

  const handleDragEnd = (event: any) => {
    const { active, over } = event;
    setActiveTask(null);

    if (!over) return;

    const taskId = active.id;
    const dropTargetId = String(over.id); // "unassigned" | "resourceId:status"

    if (dropTargetId === "unassigned") {
      updateTask(taskId, {
        resourceId: undefined,
        status: "todo",
        progress: 0,
      });
      return;
    }

    const [dropResourceId, dropStatus] = dropTargetId.split(":");
    if (dropResourceId && dropStatus) {
      updateTask(taskId, {
        resourceId: dropResourceId,
        status: dropStatus as "todo" | "in_progress" | "done",
        progress: dropStatus === "done" ? 100 : dropStatus === "todo" ? 0 : 50,
      });
    }
  };

  return (
    <div className="flex flex-col h-full bg-white select-none">
      <DndContext
        sensors={sensors}
        collisionDetection={closestCorners}
        onDragStart={handleDragStart}
        onDragEnd={handleDragEnd}
      >
        <div className="flex-1 overflow-hidden flex gap-6 bg-slate-50/30 p-4 sm:p-6">
          {/* Unassigned Backlog (Left Pane) */}
          <div className="w-72 bg-slate-100 border border-slate-200 rounded-lg flex flex-col overflow-hidden shrink-0 shadow-inner">
            <div className="p-4 border-b border-slate-200 bg-slate-50 flex justify-between items-center z-10 shrink-0 shadow-sm">
              <div className="font-bold text-slate-700">未割り当て (Backlog)</div>
              <span className="bg-slate-200 text-slate-600 text-xs px-2 py-0.5 rounded-full">
                {unassignedTasks.length}
              </span>
            </div>
            <DroppableColumn
              id="unassigned"
              className="flex-1 overflow-y-auto p-3 flex flex-col gap-2 relative bg-slate-100/50"
            >
              {unassignedTasks.length === 0 ? (
                <div className="text-center p-8 text-slate-400 text-sm">
                  未割り当てのタスクはありません
                </div>
              ) : (
                unassignedTasks.map((t) => <DraggableTaskCard key={t.id} task={t} />)
              )}
            </DroppableColumn>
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
                      <DroppableColumn
                        key={status}
                        id={`${resource.id}:${status}`}
                        className="p-3 border-r border-slate-100 last:border-r-0 bg-white hover:bg-blue-50/30 transition-colors flex flex-col gap-2 relative"
                      >
                        {columnTasks.map((t) => (
                          <DraggableTaskCard key={t.id} task={t} />
                        ))}
                        {columnTasks.length === 0 && (
                          <div className="text-transparent group-hover:text-slate-300 text-xs font-medium text-center py-6 border-2 border-transparent border-dashed rounded-lg group-hover:border-slate-200 select-none transition-colors">
                            Drop Here
                          </div>
                        )}
                      </DroppableColumn>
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

        <DragOverlay>
          {activeTask ? <TaskCardStatic task={activeTask} /> : null}
        </DragOverlay>
      </DndContext>
    </div>
  );
}


"use client";
import { getParentTaskIds } from "@/lib/taskHierarchy";
import { TaskLabel } from "@/components/TaskLabel";
import { roundWorkHours, sumWorkHours } from "@/lib/workHoursMath";
import { resolveFeverZone, type FeverZoneThresholds } from "@/lib/feverZone";
import { getFeverMetricsAtDate } from "@/lib/scheduling/feverMetrics";
import { useStore, Task, Resource, TaskStatusLog } from "@/lib/store";
import { Flame, CheckCircle2, Play, Pause, AlertCircle, Target, ChevronDown, ChevronUp, ChevronLeft, ChevronRight, Calendar, Info, Check, Filter } from "lucide-react";
import { useMemo, useState, useEffect } from "react";
import { DndContext, DragOverlay, closestCorners, PointerSensor, useSensor, useSensors, DragStartEvent, DragEndEvent } from "@dnd-kit/core";
import { SortableContext, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { Dialog } from "@/components/Dialog";

// Utility to format dates
const toLocalDateStr = (d: Date) => {
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
};

const parseLocalDate = (dateStr: string) => {
  const [yyyy, mm, dd] = dateStr.split('-');
  return new Date(Number(yyyy), Number(mm) - 1, Number(dd));
};

const getFeverColor = (ccProgress: number, bufferConsumption: number, zones: FeverZoneThresholds) => {
  const zone = resolveFeverZone({ ccProgress, bufferConsumption, thresholds: zones });
  if (zone === "danger") return { label: "危険", bg: "bg-red-500", bgLight: "bg-red-50", text: "text-red-700" };
  if (zone === "warning") return { label: "注意", bg: "bg-amber-500", bgLight: "bg-amber-50", text: "text-amber-700" };
  return { label: "安全", bg: "bg-emerald-500", bgLight: "bg-emerald-50", text: "text-emerald-700" };
};

// ==========================================
// Sortable Task Card Component
// ==========================================
interface TaskCardProps {
  task: Task;
  variant: "done" | "today" | "blocked" | "backlog";
  date: string;
  isOverlay?: boolean;
  columnResourceId?: string;
  sortableId?: string;
}

const TaskCard = ({ task, variant, date, isOverlay = false, columnResourceId, sortableId }: TaskCardProps) => {
  const { updateTask, dailyScrumRecords, updateDailyScrumGoal, addTaskIssue, resolveTaskIssue, resources } = useStore();

  const [editingRem, setEditingRem] = useState(false);
  const [tempRem, setTempRem] = useState(String(task.remainingDuration ?? Math.max(0, roundWorkHours(task.duration - (task.actualDuration || 0)))));

  const [editingGoal, setEditingGoal] = useState(false);
  const [addingIssue, setAddingIssue] = useState(false);
  const [newIssueText, setNewIssueText] = useState("");

  const effectiveResourceId = columnResourceId || task.resourceId;
  const record = dailyScrumRecords[date];
  const goalKey = effectiveResourceId ? `${effectiveResourceId}-${task.id}` : task.id;
  const goal = record?.goals?.[goalKey] || "";
  const [tempGoal, setTempGoal] = useState(goal);

  useEffect(() => { setTempGoal(goal); }, [goal]);

  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: sortableId || task.id, data: { type: "Task", task, variant } });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.4 : 1,
    touchAction: "none" // Ensures smooth dragging on touch devices without scrolling
  };

  const saveRem = () => {
    const val = parseFloat(tempRem);
    if (!isNaN(val) && val >= 0) {
      updateTask(task.id, { remainingDuration: val });
    }
    setEditingRem(false);
  };

  const saveGoal = () => {
    if (effectiveResourceId) {
      updateDailyScrumGoal(date, effectiveResourceId, task.id, tempGoal);
    }
    setEditingGoal(false);
  };

  const handleAddIssue = () => {
    if (newIssueText.trim()) {
      addTaskIssue(task.id, newIssueText.trim());
      setNewIssueText("");
    }
    setAddingIssue(false);
  };



  const borderColors = {
    done: "border-emerald-200 bg-emerald-50/30",
    today: "border-blue-200 bg-white shadow-sm hover:shadow",
    blocked: "border-orange-300 bg-orange-50/50 shadow-sm hover:shadow",
    backlog: "border-slate-200 bg-slate-50 shadow-sm hover:shadow"
  };

  const hasActiveIssue = task.issues?.some(iss => iss.status === "active");
  const isPlannedTodayBy = useMemo(() => {
    if (variant !== "backlog" || !record?.resourcePlans) return [];
    return Object.keys(record.resourcePlans).filter(resId =>
      record.resourcePlans[resId].plannedTaskIds.includes(task.id) ||
      record.resourcePlans[resId].blockedTaskIds.includes(task.id)
    );
  }, [variant, record, task.id]);

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={`group relative flex flex-col gap-2 p-3 rounded-lg border shadow-sm transition-all text-left w-full cursor-grab active:cursor-grabbing ${isOverlay ? "shadow-xl ring-2 ring-blue-500 scale-105 z-50 bg-white" : "bg-white"} ${borderColors[variant]}`}
      {...attributes}
      {...listeners}
    >
      <div className="flex justify-between items-start gap-2">
        <div className="flex flex-col gap-1 flex-1 min-w-0">
          <div className="flex items-center gap-1.5 flex-wrap min-w-0">
            {isPlannedTodayBy.length > 0 && variant === "backlog" && (
              <span className="flex text-blue-700 bg-blue-100 px-1.5 py-0.5 rounded text-[10px] items-center font-bold break-words whitespace-normal max-w-full" title="本日の予定に組み込まれています">
                本日{isPlannedTodayBy.map(id => resources.find(r => r.id === id)?.name).filter(Boolean).join("・")}さんが予定
              </span>
            )}
            {columnResourceId && task.resourceId && task.resourceId !== columnResourceId && variant !== "done" && variant !== "backlog" && (
              <span className="flex text-emerald-700 bg-emerald-100 px-1.5 py-0.5 rounded text-[10px] items-center font-bold break-words whitespace-normal max-w-full" title="本来の担当者をサポートしています">
                {resources.find(r => r.id === task.resourceId)?.name || "他"}さんの手伝い
              </span>
            )}
            {task.isCritical && task.status !== "done" && (
              <span className="flex shrink-0 text-red-600 bg-red-100 px-1 py-0.5 rounded text-[10px] items-center font-bold uppercase">
                <Flame className="w-3 h-3 mr-0.5" /> CC
              </span>
            )}
            <h4 className={`w-full min-w-0 font-semibold text-sm break-words leading-tight ${variant === "done" ? "text-slate-500" : "text-slate-800"}`}>
              <TaskLabel task={task} nameClassName={variant === "done" ? "line-through" : undefined} />
            </h4>
          </div>

          <div className="flex items-center gap-3 text-xs text-slate-500 mt-1" onPointerDown={(e) => e.stopPropagation()}>
            <span className="bg-slate-100/80 px-1.5 py-0.5 rounded font-mono">予定: {task.duration}h</span>
            <span className="flex items-center gap-1">
              残:
              {editingRem && variant !== "done" ? (
                <input
                  type="number" min="0" step="0.5" autoFocus
                  className="w-12 px-1 py-0.5 border border-blue-400 rounded outline-none font-mono text-blue-700 bg-white cursor-text"
                  value={tempRem}
                  onChange={(e) => setTempRem(e.target.value)}
                  onBlur={saveRem}
                  onKeyDown={(e) => e.key === "Enter" && saveRem()}
                />
              ) : (
                <span
                  className={`font-mono font-bold px-1 rounded ${variant !== "done" ? "text-blue-600 cursor-pointer hover:underline hover:bg-blue-50" : "text-slate-500"}`}
                  onClick={() => variant !== "done" && setEditingRem(true)}
                >
                  {task.remainingDuration !== undefined ? task.remainingDuration : Math.max(0, roundWorkHours(task.duration - (task.actualDuration || 0)))}h
                </span>
              )}
            </span>
          </div>
        </div>
      </div>

      {/* Goal Field */}
      {variant !== "backlog" && (
        <div className={`mt-1 border rounded p-1.5 flex flex-col gap-1 text-xs ${variant === "done" ? "bg-transparent border-transparent opacity-60" : "bg-blue-50/50 border-blue-100"}`} onPointerDown={(e) => e.stopPropagation()}>
          <div className="flex items-center gap-1 font-semibold text-blue-700">
            <Target className="w-3 h-3" /> 今日の目標:
          </div>
          {editingGoal && variant !== "done" ? (
            <input
              type="text" autoFocus
              className="px-1.5 py-0.5 border border-blue-300 rounded outline-none text-blue-900 bg-white cursor-text"
              value={tempGoal}
              onChange={(e) => setTempGoal(e.target.value)}
              onBlur={saveGoal}
              onKeyDown={(e) => {
                if (e.key === "Enter") saveGoal();
                if (e.key === "Escape") setEditingGoal(false);
                e.stopPropagation();
              }}
            />
          ) : (
            <div
              className={`px-1 py-0.5 rounded min-h-[20px] ${variant !== "done" ? "cursor-text hover:bg-blue-100/50" : ""} ${goal ? "text-blue-900" : "text-blue-400/70"}`}
              onClick={() => variant !== "done" && setEditingGoal(true)}
            >
              {goal || "（目標を入力）"}
            </div>
          )}
        </div>
      )}

      {/* Issues Field */}
      {(variant === "blocked" || (task.issues && task.issues.length > 0)) && (
        <div className={`mt-1 border rounded p-2 flex flex-col gap-1.5 text-xs ${variant === "done" ? "bg-transparent border-transparent opacity-60" : "bg-orange-50/50 border-orange-200"}`} onPointerDown={(e) => e.stopPropagation()}>
          <div className="flex items-center justify-between gap-1 font-semibold text-orange-700">
            <div className="flex items-center gap-1">
              <AlertCircle className="w-3 h-3" /> 保留・待ち理由:
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            {task.issues?.map(issue => (
              <div key={issue.id} className={`flex items-start justify-between gap-2 p-1.5 rounded border ${issue.status === "resolved" ? "bg-slate-50 border-slate-200" : "bg-white border-orange-200 shadow-sm"}`}>
                <span className={`flex-1 break-words leading-tight mt-0.5 ${issue.status === "resolved" ? "text-slate-500 line-through text-[11px]" : "text-orange-900"}`}>
                  {issue.text}
                </span>
                {issue.status === "active" && variant !== "done" && (
                  <button
                    onClick={() => resolveTaskIssue(task.id, issue.id)}
                    className="shrink-0 flex items-center gap-1 text-[10px] bg-white border border-orange-200 px-1.5 py-0.5 rounded text-orange-600 hover:bg-orange-100 hover:border-orange-300 transition-colors cursor-pointer"
                  >
                    <Check className="w-3 h-3" /> 解決
                  </button>
                )}
              </div>
            ))}

            {addingIssue && variant !== "done" ? (
              <div className="flex gap-1 mt-1">
                <input
                  type="text" autoFocus placeholder="問題を記述..."
                  className="flex-1 px-1.5 py-0.5 border border-orange-300 rounded outline-none bg-white text-orange-900 cursor-text"
                  value={newIssueText}
                  onChange={(e) => setNewIssueText(e.target.value)}
                  onBlur={() => { if (!newIssueText.trim()) setAddingIssue(false); }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") handleAddIssue();
                    if (e.key === "Escape") setAddingIssue(false);
                    e.stopPropagation();
                  }}
                />
                <button onClick={handleAddIssue} className="px-2 py-0.5 bg-orange-500 text-white rounded font-bold cursor-pointer hover:bg-orange-600 text-[10px]">追加</button>
              </div>
            ) : (
              variant !== "done" && (
                <button
                  onClick={() => setAddingIssue(true)}
                  className="text-left text-orange-600/70 hover:text-orange-600 hover:bg-orange-100/50 px-1 py-0.5 rounded text-[11px] mt-0.5 cursor-pointer"
                >
                  + 新しい保留・待ち理由を追加
                </button>
              )
            )}
          </div>
        </div>
      )}
    </div>
  );
};

// ==========================================
// Sortable Column Component
// ==========================================
import { useDroppable } from "@dnd-kit/core";

const SortableColumn = ({ id, title, icon, tasks, variant, date, bgClass, resourceId }: any) => {
  const { setNodeRef } = useDroppable({ id });

  return (
    <div className={`p-4 flex flex-col gap-3 ${bgClass} flex-1 min-w-[250px]`}>
      <h4 className="font-bold text-slate-800 text-sm flex items-center justify-between border-b border-slate-200/50 pb-2">
        <span className="flex items-center gap-2">
          {icon} {title}
        </span>
        <span className="bg-slate-200/70 text-slate-600 text-[10px] px-1.5 py-0.5 rounded-full">{tasks.length}</span>
      </h4>
      <div ref={setNodeRef} className="flex flex-col gap-3 min-h-[150px] h-full">
        <SortableContext id={id} items={tasks.map((t: Task) => `${id}-${t.id}`)} strategy={verticalListSortingStrategy}>
          {tasks.length > 0 ? (
            tasks.map((t: Task) => <TaskCard key={`${id}-${t.id}`} sortableId={`${id}-${t.id}`} task={t} variant={variant} date={date} columnResourceId={resourceId} />)
          ) : (
            <div className="flex items-center justify-center h-20 text-xs text-slate-400 border-2 border-dashed border-slate-200 rounded-lg">
              タスクをドラッグ
            </div>
          )}
        </SortableContext>
      </div>
    </div>
  );
};

// ==========================================
// Resource Section
// ==========================================
const ResourceSection = ({
  resource,
  tasks,
  taskStatusLogs,
  dailyLogs,
  dateStr,
  record,
  yesterdayRecord
}: {
  resource: Resource,
  tasks: Task[],
  taskStatusLogs: TaskStatusLog[],
  dailyLogs: any[],
  dateStr: string,
  record: any,
  yesterdayRecord: any
}) => {
  const [isCollapsed, setIsCollapsed] = useState(false);

  const parentIds = useMemo(() => getParentTaskIds(tasks), [tasks]);

  // Yesterday Logic:
  const prevDateObj = parseLocalDate(dateStr);
  prevDateObj.setDate(prevDateObj.getDate() - 1);
  const prevDateStr = toLocalDateStr(prevDateObj);

  const yesterdayTasks = useMemo(() => {
    // 実績ログ由来: ログのresourceIdで既にフィルタ済みなので、タスク本体のresourceIdでは除外しない
    const loggedTaskIds = new Set(
      dailyLogs.filter(l => l.date === prevDateStr && l.resourceId === resource.id).map(l => l.taskId)
    );
    // ステータスログ由来: resourceIdを持たないため、タスク本体の担当者で判定する
    const completedLogIds = new Set(
      taskStatusLogs.filter(l => l.date.startsWith(prevDateStr) && l.progress === 100).map(l => l.taskId)
    );
    return tasks.filter(t =>
      !parentIds.has(t.id) && (loggedTaskIds.has(t.id) || (completedLogIds.has(t.id) && t.resourceId === resource.id))
    );
  }, [tasks, parentIds, dailyLogs, taskStatusLogs, prevDateStr, resource.id]);

  const yesterdayPlannedIds = yesterdayRecord?.resourcePlans?.[resource.id]?.plannedTaskIds || [];

  // Today/Blocked Logic
  const plan = useMemo(() => {
    return record?.resourcePlans?.[resource.id] || { plannedTaskIds: [], blockedTaskIds: [] };
  }, [record?.resourcePlans, resource.id]);

  const todayTasks = useMemo(() => {
    return plan.plannedTaskIds.map((id: string) => tasks.find(t => t.id === id)).filter((task: Task | undefined): task is Task => !!task && !parentIds.has(task.id));
  }, [plan.plannedTaskIds, tasks, parentIds]);

  const blockedTasks = useMemo(() => {
    return plan.blockedTaskIds.map((id: string) => tasks.find(t => t.id === id)).filter((task: Task | undefined): task is Task => !!task && !parentIds.has(task.id));
  }, [plan.blockedTaskIds, tasks, parentIds]);

  return (
    <div className="bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden mb-6 flex flex-col shrink-0">
      <div
        className="bg-slate-50 border-b border-slate-200 px-4 py-3 flex items-center justify-between cursor-pointer hover:bg-slate-100 transition-colors"
        onClick={() => setIsCollapsed(!isCollapsed)}
      >
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-full bg-blue-100 text-blue-700 flex items-center justify-center font-bold">
            {resource.name.charAt(0)}
          </div>
          <div>
            <h3 className="font-bold text-slate-800 text-lg leading-tight">{resource.name}</h3>
            <span className="text-xs text-slate-500">{resource.role || "メンバー"}</span>
          </div>
        </div>
        <button className="text-slate-400 hover:text-slate-600">
          {isCollapsed ? <ChevronDown className="w-5 h-5" /> : <ChevronUp className="w-5 h-5" />}
        </button>
      </div>

      {!isCollapsed && (
        <div className="flex flex-col lg:flex-row divide-y lg:divide-y-0 lg:divide-x divide-slate-100 overflow-x-auto min-h-[300px]">
          {/* Yesterday */}
          <div className="p-4 flex flex-col gap-3 bg-slate-50/50 flex-1 min-w-[220px]">
            <h4 className="font-bold text-slate-600 text-sm flex items-center justify-between border-b border-slate-200 pb-2">
              <span className="flex items-center gap-2"><CheckCircle2 className="w-4 h-4 text-emerald-500" /> 昨日やったこと</span>
              <span className="bg-slate-200/70 text-slate-600 text-[10px] px-1.5 py-0.5 rounded-full">{yesterdayTasks.length}</span>
            </h4>
            <div className="flex flex-col gap-3 h-full">
              {yesterdayTasks.length > 0 ? (
                yesterdayTasks.map(t => {
                  const wasPlanned = yesterdayPlannedIds.includes(t.id);
                  const isDone = t.status === "done";
                  const logsYesterday = dailyLogs.filter(l => l.date === prevDateStr && l.taskId === t.id && l.resourceId === resource.id);
                  const hoursLogged = sumWorkHours(logsYesterday);

                  return (
                    <div key={t.id} className="border rounded-lg p-2.5 bg-white border-slate-200 flex flex-col gap-1.5 shadow-sm">
                      <div className="flex justify-between items-start gap-2">
                        <h4 className={`min-w-0 font-semibold text-xs leading-tight ${isDone ? "text-slate-500" : "text-slate-700"}`}><TaskLabel task={t} nameClassName={isDone ? "line-through" : undefined} /></h4>
                        {wasPlanned ? (
                          <span className="shrink-0 text-[10px] bg-emerald-100 text-emerald-700 px-1.5 py-0.5 rounded font-bold">予定通り</span>
                        ) : (
                          <span className="shrink-0 text-[10px] bg-slate-200 text-slate-600 px-1.5 py-0.5 rounded font-bold">予定外</span>
                        )}
                      </div>
                      <div className="flex items-center gap-2 text-[10px] text-slate-500 font-mono bg-slate-50 p-1 rounded">
                        <span>実績: {hoursLogged}h</span>
                        {isDone && <span className="text-emerald-600 font-bold ml-auto">完了!</span>}
                      </div>
                    </div>
                  );
                })
              ) : (
                <div className="flex items-center justify-center h-20 text-xs text-slate-400">
                  昨日の実績はありません
                </div>
              )}
            </div>
          </div>

          <SortableColumn id={`today-${resource.id}`} resourceId={resource.id} title="今日やること" icon={<Play className="w-4 h-4 text-blue-500" />} tasks={todayTasks} variant="today" date={dateStr} bgClass="bg-white" />
          <SortableColumn id={`blocked-${resource.id}`} resourceId={resource.id} title="保留・待ち" icon={<AlertCircle className="w-4 h-4 text-orange-500" />} tasks={blockedTasks} variant="blocked" date={dateStr} bgClass="bg-orange-50/10" />
        </div>
      )}
    </div>
  );
};

// ==========================================
// Main View
// ==========================================
export default function DailyScrumView() {
  const { undoRevision, tasks, resources, projectStartDate, workingHoursPerDay, bufferConfig, feverZones, taskStatusLogs, dailyLogs, getOrCreateDailyScrumRecord, syncDailyScrumRecord, updateDailyScrumPlan, updateTask } = useStore();
  const [dateStr, setDateStr] = useState(toLocalDateStr(new Date()));
  const [activeTask, setActiveTask] = useState<Task | null>(null);

  // Global Backlog Filters
  const [filterResourceId, setFilterResourceId] = useState<string>("all");
  const [filterStatus, setFilterStatus] = useState<string>("all");

  const [pendingDrop, setPendingDrop] = useState<{
    activeTask: Task;
    activeCol: string;
    activeResId: string;
    overCol: string;
    overResId: string;
    overId: string;
  } | null>(null);

  // Initialize records
  useEffect(() => {
    getOrCreateDailyScrumRecord(dateStr);
    const today = toLocalDateStr(new Date());
    if (dateStr >= today) syncDailyScrumRecord(dateStr, today);

    const prevDate = parseLocalDate(dateStr);
    prevDate.setDate(prevDate.getDate() - 1);
    getOrCreateDailyScrumRecord(toLocalDateStr(prevDate));
  }, [dateStr, getOrCreateDailyScrumRecord, syncDailyScrumRecord, undoRevision]);

  const record = useStore(s => s.dailyScrumRecords[dateStr]);
  const prevDateObj = parseLocalDate(dateStr);
  prevDateObj.setDate(prevDateObj.getDate() - 1);
  const prevDateStr = toLocalDateStr(prevDateObj);
  const yesterdayRecord = useStore(s => s.dailyScrumRecords[prevDateStr]);

  const latestFever = useMemo(() => getFeverMetricsAtDate(
    { tasks, resources, projectStartDate, workingHoursPerDay, bufferConfig }, dailyLogs, taskStatusLogs, dateStr,
  ), [tasks, resources, projectStartDate, workingHoursPerDay, bufferConfig, dailyLogs, taskStatusLogs, dateStr]);
  const feverColor = latestFever ? getFeverColor(latestFever.ccProgress, latestFever.bufferConsumption, feverZones) : getFeverColor(0,0,feverZones);

  // Sensors for DND: Removed KeyboardSensor to prevent input freezing issues
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } })
  );

  // Only use leaf tasks for the board
  const leafTasks = useMemo(() => {
    const parentIds = getParentTaskIds(tasks);
    return tasks.filter(t => !parentIds.has(t.id));
  }, [tasks]);

  // Global Backlog Tasks Calculation
  const globalBacklogTasks = useMemo(() => {
    if (!record) return [];

    // Find all planned/blocked task IDs across all resources for the current date
    const allPlannedIds = new Set<string>();
    const allBlockedIds = new Set<string>();

    Object.values(record.resourcePlans).forEach(plan => {
      plan.plannedTaskIds.forEach(id => allPlannedIds.add(id));
      plan.blockedTaskIds.forEach(id => allBlockedIds.add(id));
    });

    let filtered = leafTasks.filter(t =>
      t.type !== "project_buffer" && t.type !== "feeding_buffer" &&
      t.status !== "done"
    );

    // Apply UI Filters
    if (filterResourceId !== "all") {
      filtered = filtered.filter(t => t.resourceId === filterResourceId);
    }
    if (filterStatus !== "all") {
      filtered = filtered.filter(t => t.status === filterStatus);
    }

    return filtered;
  }, [leafTasks, record, filterResourceId, filterStatus]);

  const handleDragStart = (event: DragStartEvent) => {
    const { active } = event;
    setActiveTask(active.data.current?.task || null);
  };

  const executeDrop = (
    activeTask: Task,
    activeCol: string,
    activeResId: string,
    overCol: string,
    overResId: string,
    overId: string,
    action: "takeover" | "help"
  ) => {
    // 1. Reordering in the SAME column
    if (activeCol === overCol && activeResId === overResId && activeCol !== "backlog") {
       const plan = record.resourcePlans[activeResId] || { plannedTaskIds: [], blockedTaskIds: [] };
       let arr = activeCol === "today" ? [...plan.plannedTaskIds] : [...plan.blockedTaskIds];

       const oldIndex = arr.indexOf(activeTask.id);
       let newIndex = arr.indexOf(overId);
       if (newIndex === -1) newIndex = arr.length;

       if (oldIndex !== -1 && newIndex !== -1) {
         arr.splice(oldIndex, 1);
         arr.splice(newIndex, 0, activeTask.id);

         const newPlanned = activeCol === "today" ? arr : plan.plannedTaskIds;
         const newBlocked = activeCol === "blocked" ? arr : plan.blockedTaskIds;
         updateDailyScrumPlan(dateStr, activeResId, newPlanned, newBlocked);
       }
       return;
    }

    // 2. Moving between columns or resources
    // Remove from active (ONLY if action === "takeover")
    let activePlan = record.resourcePlans[activeResId] || { plannedTaskIds: [], blockedTaskIds: [] };
    let newActivePlanned = action === "takeover" ? activePlan.plannedTaskIds.filter(id => id !== activeTask.id) : [...activePlan.plannedTaskIds];
    let newActiveBlocked = action === "takeover" ? activePlan.blockedTaskIds.filter(id => id !== activeTask.id) : [...activePlan.blockedTaskIds];

    // Add to over
    let overPlan = activeResId === overResId ?
      { plannedTaskIds: newActivePlanned, blockedTaskIds: newActiveBlocked } :
      (record.resourcePlans[overResId] || { plannedTaskIds: [], blockedTaskIds: [] });

    let newOverPlanned = [...overPlan.plannedTaskIds];
    let newOverBlocked = [...overPlan.blockedTaskIds];

    // Prevent duplicates
    newOverPlanned = newOverPlanned.filter(id => id !== activeTask.id);
    newOverBlocked = newOverBlocked.filter(id => id !== activeTask.id);

    if (overCol === "today") {
      let idx = newOverPlanned.indexOf(overId);
      if (idx === -1) idx = newOverPlanned.length;
      newOverPlanned.splice(idx, 0, activeTask.id);
    } else if (overCol === "blocked") {
      let idx = newOverBlocked.indexOf(overId);
      if (idx === -1) idx = newOverBlocked.length;
      newOverBlocked.splice(idx, 0, activeTask.id);
    }

    // Save active plan
    if (activeResId && activeResId !== overResId && action === "takeover") {
      updateDailyScrumPlan(dateStr, activeResId, newActivePlanned, newActiveBlocked);
    }

    // Save over plan
    if (overCol !== "backlog") {
      updateDailyScrumPlan(dateStr, overResId, newOverPlanned, newOverBlocked);
    }

    // Update global task status/resource (only when editing today's plan)
    const today = toLocalDateStr(new Date());
    if (dateStr === today) {
      const updates: Partial<Task> = {};
      if (overCol === "today") updates.status = "in_progress";
      if (overCol === "blocked") updates.status = "on_hold";
      if (action === "takeover" && overCol !== "backlog" && activeTask.resourceId !== overResId) {
        updates.resourceId = overResId;
      }

      if (Object.keys(updates).length > 0) {
        updateTask(activeTask.id, updates);
      }
    }
  };

  const handleDragEnd = (event: DragEndEvent) => {
    setActiveTask(null);
    const { active, over } = event;
    if (!over) return;

    const overContainer = over.data.current?.sortable?.containerId || String(over.id);
    const activeTask = active.data.current?.task as Task;
    if (!activeTask || !overContainer || !record) return;

    let overCol = "";
    let overResId = "";
    if (overContainer === "global-backlog") {
      overCol = "backlog";
    } else {
      const parts = overContainer.split('-');
      overCol = parts[0];
      overResId = parts.slice(1).join('-');
    }

    let activeResId = activeTask.resourceId || "";
    let activeCol = "backlog";

    const activeContainer = active.data.current?.sortable?.containerId;
    if (activeContainer && activeContainer !== "global-backlog") {
      const parts = String(activeContainer).split('-');
      activeCol = parts[0];
      activeResId = parts.slice(1).join('-');
    }

    // overIdはドロップ先タスクの生IDを使う（配列中のIDと一致させるため）
    const overTaskId = over.data.current?.task?.id || "";

    const isMovingToOtherPerson = overCol !== "backlog" && activeTask.resourceId && activeTask.resourceId !== overResId && activeResId !== overResId;

    if (isMovingToOtherPerson) {
      setPendingDrop({
        activeTask,
        activeCol,
        activeResId,
        overCol,
        overResId,
        overId: overTaskId
      });
      return;
    }

    executeDrop(activeTask, activeCol, activeResId, overCol, overResId, overTaskId, "takeover");
  };

  const shiftDate = (days: number) => {
    const d = parseLocalDate(dateStr);
    d.setDate(d.getDate() + days);
    setDateStr(toLocalDateStr(d));
  };

  return (
    <div className="flex flex-col h-full bg-slate-100/50 overflow-hidden">
      {/* Top Header */}
      <div className="bg-white border-b border-slate-200 px-4 py-3 shadow-sm z-20 flex flex-wrap gap-4 md:gap-8 items-center shrink-0 justify-between">

        {/* Date Switcher */}
        <div className="flex items-center gap-2 bg-slate-100 rounded-lg p-1 border border-slate-200">
          <button onClick={() => shiftDate(-1)} className="p-1.5 rounded hover:bg-white text-slate-600 shadow-sm transition-all"><ChevronLeft className="w-4 h-4" /></button>
          <div className="flex items-center gap-2 px-3 font-bold text-slate-700 min-w-[140px] justify-center">
            <Calendar className="w-4 h-4 text-blue-500" />
            {dateStr}
            {dateStr === toLocalDateStr(new Date()) && <span className="text-[10px] bg-blue-100 text-blue-700 px-1.5 py-0.5 rounded ml-1">今日</span>}
          </div>
          <button onClick={() => shiftDate(1)} className="p-1.5 rounded hover:bg-white text-slate-600 shadow-sm transition-all"><ChevronRight className="w-4 h-4" /></button>
        </div>

        <div className="flex items-center gap-6">
          <div className="flex items-center gap-3">
            <span className="text-sm font-bold text-slate-700">プロジェクト健康状態:</span>
            <div className={`flex items-center gap-2 px-3 py-1.5 rounded-full border ${feverColor.bgLight} border-current`}>
              <div className={`w-3 h-3 rounded-full ${feverColor.bg} shadow-inner`}></div>
              <span className={`text-sm font-bold ${feverColor.text}`}>
                {feverColor.label} (バッファ消費 {latestFever ? Math.round(latestFever.bufferConsumption) : 0}%)
              </span>
            </div>
          </div>
          <div className="h-6 w-px bg-slate-200 hidden md:block"></div>
          <div className="flex flex-col">
            <span className="text-slate-500 text-xs">全体CC進捗</span>
            <span className="font-bold text-slate-700 text-base leading-none">{latestFever ? Math.round(latestFever.ccProgress) : 0}%</span>
          </div>
        </div>

      </div>

      {/* Main Layout: Left Backlog, Right Resources */}
      <div className="flex-1 flex flex-col lg:flex-row overflow-hidden p-4 md:p-6 bg-slate-100/50 gap-6">

        <DndContext sensors={sensors} collisionDetection={closestCorners} onDragStart={handleDragStart} onDragEnd={handleDragEnd}>

          {/* LEFT: Global Backlog */}
          <div className="w-full lg:w-[320px] bg-white border border-slate-200 rounded-xl shadow-sm flex flex-col shrink-0 overflow-hidden h-full">
            <div className="bg-slate-50 border-b border-slate-200 px-4 py-3">
              <h3 className="font-bold text-slate-800 flex items-center justify-between mb-3">
                <span className="flex items-center gap-2">
                  <CheckCircle2 className="w-5 h-5 text-slate-400" />
                  プロジェクトバックログ
                </span>
                <span className="bg-slate-200 text-slate-600 text-xs px-2 py-0.5 rounded-full">{globalBacklogTasks.length}</span>
              </h3>

              <div className="flex flex-col gap-2 text-xs">
                <div className="flex items-center gap-2">
                  <Filter className="w-3.5 h-3.5 text-slate-400" />
                  <select
                    className="flex-1 border border-slate-200 rounded px-1.5 py-1 outline-none text-slate-700 cursor-pointer bg-white"
                    value={filterResourceId}
                    onChange={(e) => setFilterResourceId(e.target.value)}
                  >
                    <option value="all">全ての担当者</option>
                    {resources.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
                  </select>
                </div>
                <div className="flex items-center gap-2 pl-5">
                  <select
                    className="flex-1 border border-slate-200 rounded px-1.5 py-1 outline-none text-slate-700 cursor-pointer bg-white"
                    value={filterStatus}
                    onChange={(e) => setFilterStatus(e.target.value)}
                  >
                    <option value="all">全てのステータス</option>
                    <option value="todo">未着手</option>
                    <option value="in_progress">進行中</option>
                    <option value="on_hold">保留</option>
                  </select>
                </div>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-4 custom-scrollbar">
              <div ref={useDroppable({ id: "global-backlog" }).setNodeRef} className="min-h-full flex flex-col gap-3 pb-8">
                <SortableContext id="global-backlog" items={globalBacklogTasks.map(t => `global-backlog-${t.id}`)} strategy={verticalListSortingStrategy}>
                  {globalBacklogTasks.length > 0 ? (
                    globalBacklogTasks.map(t => <TaskCard key={`global-backlog-${t.id}`} sortableId={`global-backlog-${t.id}`} task={t} variant="backlog" date={dateStr} />)
                  ) : (
                    <div className="flex items-center justify-center h-20 text-xs text-slate-400 border-2 border-dashed border-slate-200 rounded-lg">
                      表示するタスクがありません
                    </div>
                  )}
                </SortableContext>
              </div>
            </div>
          </div>

          {/* RIGHT: Resources Boards */}
          <div className="flex-1 overflow-y-auto custom-scrollbar pr-2 h-full">
            <div className="max-w-[1400px] mx-auto flex flex-col pb-10">
              {resources.map(resource => (
                <ResourceSection
                  key={resource.id}
                  resource={resource}
                  tasks={tasks}
                  taskStatusLogs={taskStatusLogs}
                  dailyLogs={dailyLogs}
                  dateStr={dateStr}
                  record={record}
                  yesterdayRecord={yesterdayRecord}
                />
              ))}
            </div>
          </div>

          <DragOverlay>
            {activeTask ? <TaskCard task={activeTask} variant="today" date={dateStr} isOverlay /> : null}
          </DragOverlay>

        </DndContext>
      </div>

      {/* Drag & Drop Action Modal */}
      <Dialog
        isOpen={pendingDrop !== null}
        onClose={() => setPendingDrop(null)}
        title="アサイン方法の選択"
        icon={<AlertCircle className="w-5 h-5 text-blue-500" />}
        width="sm"
      >
        {pendingDrop && (
          <div className="flex flex-col gap-4">
            <p className="text-sm text-slate-600 leading-relaxed">
              元の担当者（<strong>{resources.find(r => r.id === pendingDrop.activeTask.resourceId)?.name || '未定'}</strong>）からタスクを引き継ぎますか？それともこのタスクをお手伝いしますか？
            </p>
            <div className="flex flex-col gap-2 mt-2">
              <button
                onClick={() => {
                  executeDrop(pendingDrop.activeTask, pendingDrop.activeCol, pendingDrop.activeResId, pendingDrop.overCol, pendingDrop.overResId, pendingDrop.overId, "takeover");
                  setPendingDrop(null);
                }}
                className="w-full bg-blue-500 hover:bg-blue-600 text-white font-bold py-2.5 px-4 rounded-lg transition-colors text-sm shadow-sm"
              >
                担当を引き継ぐ
              </button>
              <button
                onClick={() => {
                  executeDrop(pendingDrop.activeTask, pendingDrop.activeCol, pendingDrop.activeResId, pendingDrop.overCol, pendingDrop.overResId, pendingDrop.overId, "help");
                  setPendingDrop(null);
                }}
                className="w-full bg-emerald-500 hover:bg-emerald-600 text-white font-bold py-2.5 px-4 rounded-lg transition-colors text-sm shadow-sm"
              >
                このタスクを手伝う（コピー）
              </button>
              <button
                onClick={() => setPendingDrop(null)}
                className="w-full bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold py-2 px-4 rounded-lg transition-colors text-sm mt-1"
              >
                キャンセル
              </button>
            </div>
          </div>
        )}
      </Dialog>

      <style dangerouslySetInnerHTML={{__html: `
        .custom-scrollbar::-webkit-scrollbar { width: 6px; }
        .custom-scrollbar::-webkit-scrollbar-track { background: transparent; }
        .custom-scrollbar::-webkit-scrollbar-thumb { background: #cbd5e1; border-radius: 10px; }
        .custom-scrollbar::-webkit-scrollbar-thumb:hover { background: #94a3b8; }
      `}} />
    </div>
  );
}

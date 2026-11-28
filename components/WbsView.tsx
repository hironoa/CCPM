"use client";
import { useStore, Task, TaskStatus } from "@/lib/store";
import {
  Plus,
  Trash2,
  ChevronRight,
  ChevronDown,
  ListPlus,
  Indent,
  Outdent,
  GripVertical,
  Columns,
  ArrowUp,
  ArrowDown,
  Search,
  X,
  Filter,
  Check,
  Calendar,
  User,
  CheckCircle2
} from "lucide-react";
import React, { useState, useMemo, useCallback, useEffect, useRef } from "react";
import { ConflictIndicator } from "@/components/ConflictIndicator";
import { taskFieldsForEditor } from "@/lib/collaboration/editing-guard";
import { TASK_STATUS_LABEL, TASK_STATUS_TEXT_CLASS } from "@/lib/taskStatus";
import {
  getWbsClearUpdates,
  resolveAssigneePaste,
  resolveProgressForStatus,
  resolveStatusPaste,
} from "@/lib/wbsClipboard";

import { parseDurationInput, resolveDurationDraft } from "@/lib/durationInput";
import { notify } from "@/lib/notifications";
import { selectTopmostTasks } from "@/lib/wbsSelection";

const formatDate = (date?: Date) => {
  if (!date) return "";
  const d = new Date(date);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

const formatEndDate = (date?: Date) => {
  if (!date) return "";
  const d = new Date(date);
  if (d.getHours() === 0 && d.getMinutes() === 0 && d.getSeconds() === 0 && d.getMilliseconds() === 0) {
    d.setDate(d.getDate() - 1);
  }
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

const parseDateString = (val: string) => {
  if (!val) return undefined;
  const [y, m, d] = val.split("-").map(Number);
  return new Date(y, m - 1, d, 0, 0, 0, 0);
};

const parseEndDateString = (val: string) => {
  if (!val) return undefined;
  const [y, m, d] = val.split("-").map(Number);
  return new Date(y, m - 1, d + 1, 0, 0, 0, 0);
};

type ColumnId =
  | "name"
  | "duration"
  | "actualDuration"
  | "remainingDuration"
  | "assignee"
  | "predecessors"
  | "startDate"
  | "endDate"
  | "progress"
  | "status"
  | "actions";

interface ColumnDef {
  id: ColumnId;
  label: string;
  width: number;
  visible: boolean;
}

const defaultColumns: ColumnDef[] = [
  { id: "name", label: "タスク名", width: 260, visible: true },
  { id: "duration", label: "見積(h)", width: 70, visible: true },
  { id: "actualDuration", label: "実績(h)", width: 70, visible: true },
  { id: "remainingDuration", label: "残(h)", width: 70, visible: true },
  { id: "predecessors", label: "先行タスク", width: 100, visible: true },
  { id: "assignee", label: "担当", width: 90, visible: true },
  { id: "startDate", label: "開始日", width: 110, visible: true },
  { id: "endDate", label: "終了日", width: 110, visible: true },
  { id: "progress", label: "進捗", width: 120, visible: true },
  { id: "status", label: "状態", width: 80, visible: true },
  { id: "actions", label: "操作", width: 100, visible: true },
];

function DurationEditor({ task, field, row, col, hoursPerDay, initialText, onCommit, onFinish }: {
  task: Task;
  field: "duration" | "remainingDuration";
  row: number;
  col: number;
  hoursPerDay: number;
  initialText: string | null;
  onCommit: (id: string, updates: Partial<Task>) => void;
  onFinish: () => void;
}) {
  const [draft, setDraft] = useState(initialText ?? String(task[field] ?? Math.max(0, task.duration - (task.actualDuration || 0))));
  const finished = useRef(false);
  const edited = useRef(initialText !== null);
  const commit = () => {
    if (finished.current) return;
    finished.current = true;
    const resetValue = getWbsClearUpdates(["remainingDuration"], task).remainingDuration!;
    const result = resolveDurationDraft(draft, task[field] ?? resetValue, hoursPerDay, {
      allowZero: field === "remainingDuration",
      resetValue,
      edited: edited.current,
    });
    if (result.kind === "invalid") {
      notify({ tone: "warning", message: "時間として読み取れませんでした", detail: "例: 8、8h、2d、0.5人日" });
    } else if (result.kind === "update") {
      onCommit(task.id, { [field]: result.value });
    }
  };
  return <input
    type="text"
    inputMode="decimal"
    data-duration-editor
    data-row={row}
    data-col={col}
    autoFocus
    onFocus={(e) => { if (initialText === null) e.target.select(); }}
    className="w-full h-full min-h-[30px] bg-white ring-1 ring-blue-500 outline-none px-2 py-1 text-right font-mono text-sm text-slate-600"
    value={draft}
    onChange={(e) => { edited.current = true; setDraft(e.target.value); }}
    onPaste={(e) => {
      // 表側で貼り付けを適用する場合、blurやアンマウント後に下書きを送らない。
      if (/[\t\r\n]/.test(e.clipboardData.getData("text"))) finished.current = true;
    }}
    onBlur={() => { commit(); onFinish(); }}
    onKeyDown={(e) => {
      if (e.nativeEvent.isComposing) return;
      if (e.key === "Escape") finished.current = true;
      else if (e.key === "Enter" || e.key === "Tab") commit();
    }}
  />;
}

export default function WbsView() {
  const { tasks, resources, addTask, addTasks, updateTask, deleteTask, workingHoursPerDay } =
    useStore();

  const [columns, setColumns] = useState<ColumnDef[]>(() => {
    if (typeof window !== "undefined") {
      const saved = localStorage.getItem("wbs-columns");
      if (saved) {
        try {
          return JSON.parse(saved);
        } catch (e) {
          // ignore
        }
      }
    }
    return defaultColumns;
  });

  useEffect(() => {
    localStorage.setItem("wbs-columns", JSON.stringify(columns));
  }, [columns]);

  const [showColSettings, setShowColSettings] = useState(false);
  const colMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutsideColMenu = (e: MouseEvent) => {
      if (
        colMenuRef.current &&
        !colMenuRef.current.contains(e.target as Node)
      ) {
        setShowColSettings(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutsideColMenu);
    return () => document.removeEventListener("mousedown", handleClickOutsideColMenu);
  }, []);

  // Calculate WBS numbers for all tasks
  const wbsNumbers = useMemo(() => {
    const numbers = new Map<string, string>();
    const getChildren = (parentId: string | undefined) =>
      tasks.filter(
        (t) =>
          t.parentId === parentId &&
          t.type !== "project_buffer" &&
          t.type !== "feeding_buffer",
      );

    const traverse = (parentId: string | undefined, prefix: string) => {
      const children = getChildren(parentId);
      children.forEach((child, index) => {
        const num = prefix ? `${prefix}.${index + 1}` : `${index + 1}`;
        numbers.set(child.id, num);
        traverse(child.id, num);
      });
    };
    traverse(undefined, "");
    return numbers;
  }, [tasks]);

  const taskIdByWbsNo = useMemo(() => {
    const map = new Map<string, string>();
    wbsNumbers.forEach((wbs, id) => map.set(wbs, id));
    return map;
  }, [wbsNumbers]);

  // Column Resizing State
  const [resizingColId, setResizingColId] = useState<string | null>(null);
  const [resizingStartX, setResizingStartX] = useState(0);
  const [resizingStartWidth, setResizingStartWidth] = useState(0);

  const handleColResizeStart = (
    e: React.MouseEvent,
    colId: string,
    currentWidth: number,
  ) => {
    e.preventDefault();
    e.stopPropagation();
    setResizingColId(colId);
    setResizingStartX(e.clientX);
    setResizingStartWidth(currentWidth);
  };

  React.useEffect(() => {
    if (resizingColId) {
      const handleMouseMove = (e: MouseEvent) => {
        e.preventDefault();
        const delta = e.clientX - resizingStartX;
        setColumns((prev) =>
          prev.map((c) =>
            c.id === resizingColId
              ? { ...c, width: Math.max(50, resizingStartWidth + delta) }
              : c,
          ),
        );
      };
      const handleMouseUp = () => setResizingColId(null);
      window.addEventListener("mousemove", handleMouseMove);
      window.addEventListener("mouseup", handleMouseUp);
      return () => {
        window.removeEventListener("mousemove", handleMouseMove);
        window.removeEventListener("mouseup", handleMouseUp);
      };
    }
  }, [resizingColId, resizingStartX, resizingStartWidth]);

  // Column Drag and Drop State
  const [draggedColId, setDraggedColId] = useState<string | null>(null);
  const [dragOverColId, setDragOverColId] = useState<string | null>(null);

  const colDragTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  const handleColDragStart = (e: React.DragEvent, colId: string) => {
    setDraggedColId(colId);
    e.dataTransfer.effectAllowed = "move";
    colDragTimeoutRef.current = setTimeout(() => setDragOverColId(colId), 0);
  };

  const handleColDragOver = (e: React.DragEvent, colId: string) => {
    if (!draggedColId) return;
    e.preventDefault();
    if (dragOverColId !== colId) {
      setDragOverColId(colId);
    }
  };

  const handleColDrop = (e: React.DragEvent, dropColId: string) => {
    e.preventDefault();
    setDragOverColId(null);
    if (!draggedColId || draggedColId === dropColId) {
      setDraggedColId(null);
      return;
    }
    const newCols = [...columns];
    const fromIndex = newCols.findIndex((c) => c.id === draggedColId);
    const toIndex = newCols.findIndex((c) => c.id === dropColId);
    if (fromIndex >= 0 && toIndex >= 0) {
      const [removed] = newCols.splice(fromIndex, 1);
      newCols.splice(toIndex, 0, removed);
      setColumns(newCols);
    }
    setDraggedColId(null);
  };

  const handleColDragEnd = () => {
    if (colDragTimeoutRef.current) {
      clearTimeout(colDragTimeoutRef.current);
      colDragTimeoutRef.current = null;
    }
    setDraggedColId(null);
    setDragOverColId(null);
  };

  const moveColumn = (index: number, direction: "up" | "down") => {
    if (
      (direction === "up" && index === 0) ||
      (direction === "down" && index === columns.length - 1)
    )
      return;
    const newCols = [...columns];
    const targetIndex = direction === "up" ? index - 1 : index + 1;
    [newCols[index], newCols[targetIndex]] = [
      newCols[targetIndex],
      newCols[index],
    ];
    setColumns(newCols);
  };

  // Determine sticky column positions
  const stickyColumns = useMemo(() => {
    const visibleCols = columns.filter((c) => c.visible);
    const nameIndex = visibleCols.findIndex((c) => c.id === "name");

    let currentLeft = 48; // No. column width
    const styles = new Map<string, { isSticky: boolean; left: number }>();

    visibleCols.forEach((col, index) => {
      const isSticky = index <= nameIndex;
      styles.set(col.id, { isSticky, left: currentLeft });
      if (isSticky) {
        currentLeft += col.width - 1; // overlap by 1px to prevent sub-pixel gaps
      }
    });

    return styles;
  }, [columns]);

  // Excel-like selection state
  const [selectionStart, setSelectionStart] = useState<{
    r: number;
    c: number;
  } | null>(null);
  const [selectionEnd, setSelectionEnd] = useState<{
    r: number;
    c: number;
  } | null>(null);

  const activeRect = useMemo(() => {
    if (!selectionStart || !selectionEnd) return null;
    return {
      top: Math.min(selectionStart.r, selectionEnd.r),
      bottom: Math.max(selectionStart.r, selectionEnd.r),
      left: Math.min(selectionStart.c, selectionEnd.c),
      right: Math.max(selectionStart.c, selectionEnd.c),
    };
  }, [selectionStart, selectionEnd]);

  useEffect(() => {
    const handleMouseUp = () => {
      /* keep selection */
    };
    const handleClickOutside = (e: MouseEvent) => {
      if (!(e.target as HTMLElement).closest(".wbs-table-container")) {
        setSelectionStart(null);
        setSelectionEnd(null);
      }
    };
    window.addEventListener("mouseup", handleMouseUp);
    document.addEventListener("mousedown", handleClickOutside);
    return () => {
      window.removeEventListener("mouseup", handleMouseUp);
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, []);

  const handleCellMouseDown = (e: React.MouseEvent, r: number, c: number) => {
    const target = e.target as HTMLElement;
    if (target.closest("[draggable]")) {
      return;
    }
    if (
      target.tagName !== "INPUT" &&
      target.tagName !== "SELECT" &&
      e.detail === 1
    ) {
      e.preventDefault();
    }
    if (e.shiftKey) {
      if (!selectionStart) setSelectionStart({ r, c });
      setSelectionEnd({ r, c });
    } else {
      setSelectionStart({ r, c });
      setSelectionEnd({ r, c });
    }
  };

  const handleCellMouseEnter = (e: React.MouseEvent, r: number, c: number) => {
    if (e.buttons === 1 && selectionStart) {
      e.preventDefault();
      setSelectionEnd({ r, c });
    }
  };

  const [draggingIds, setDraggingIds] = useState<string[]>([]);
  const [dragOverId, setDragOverId] = useState<string | null>(null);
  const [dropPosition, setDropPosition] = useState<
    "before" | "after" | "inside" | null
  >(null);

  const dragTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  const handleDragStart = (
    e: React.DragEvent<HTMLElement>,
    id: string,
    rowIndex: number,
  ) => {
    let idsToDrag = [id];

    if (
      activeRect &&
      rowIndex >= activeRect.top &&
      rowIndex <= activeRect.bottom
    ) {
      const selectedIds = [];
      for (let r = activeRect.top; r <= activeRect.bottom; r++) {
        const t = visibleTasks[r];
        if (t) selectedIds.push(t.task.id);
      }
      if (selectedIds.includes(id)) {
        idsToDrag = selectedIds;
      }
    }

    e.dataTransfer.setData(
      "application/json",
      JSON.stringify({ type: "task", ids: idsToDrag }),
    );
    e.dataTransfer.effectAllowed = "move";
    dragTimeoutRef.current = setTimeout(() => setDraggingIds(idsToDrag), 0);
  };

  const handleDragOver = (
    e: React.DragEvent<HTMLTableRowElement>,
    id: string,
  ) => {
    e.preventDefault();
    if (draggingIds.length === 0 || draggingIds.includes(id)) return;

    const rect = e.currentTarget.getBoundingClientRect();
    const y = e.clientY - rect.top;

    let pos: "before" | "after" | "inside" = "inside";
    if (y < rect.height * 0.3) pos = "before";
    else if (y > rect.height * 0.7) pos = "after";

    // Check if target is an expanded parent
    const state = useStore.getState();
    const targetTask = state.tasks.find((t) => t.id === id);
    const hasChildren = state.tasks.some((t) => t.parentId === id);
    if (targetTask?.isExpanded && hasChildren && pos === "after") {
      pos = "inside";
    }

    if (dragOverId !== id || dropPosition !== pos) {
      setDragOverId(id);
      setDropPosition(pos);
    }
  };

  const handleDragLeave = (e: React.DragEvent<HTMLTableRowElement>) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node)) {
      setDragOverId(null);
      setDropPosition(null);
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLTableRowElement>, id: string) => {
    e.preventDefault();
    setDragOverId(null);
    setDropPosition(null);

    if (draggingIds.length === 0 || draggingIds.includes(id) || !dropPosition) {
      setDraggingIds([]);
      return;
    }

    if (draggingIds.length === 1) {
      useStore.getState().reorderTask(draggingIds[0], id, dropPosition);
    } else {
      useStore.getState().reorderTasksMulti(draggingIds, id, dropPosition);
    }
    setDraggingIds([]);
  };

  const handleDragEnd = () => {
    if (dragTimeoutRef.current) {
      clearTimeout(dragTimeoutRef.current);
      dragTimeoutRef.current = null;
    }
    setDraggingIds([]);
    setDragOverId(null);
    setDropPosition(null);
  };

  const [advFilters, setAdvFilters] = useState<{
    statuses: string[];
    assignees: string[];
    periodMode: "all" | "today" | "this_week" | "last_week" | "this_month" | "last_month" | "custom";
    periodStart: string;
    periodEnd: string;
  }>({
    statuses: [],
    assignees: [],
    periodMode: "all",
    periodStart: "",
    periodEnd: "",
  });

  const [activeMenu, setActiveMenu] = useState<"status" | "assignee" | "period" | null>(null);
  const filterMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (filterMenuRef.current && !filterMenuRef.current.contains(e.target as Node)) {
        setActiveMenu(null);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const hasFilters = advFilters.statuses.length > 0 || advFilters.assignees.length > 0 || advFilters.periodMode !== "all";

  // Flatten the tree for excel-like indexing
  const visibleTasks = useMemo(() => {
    const isMatch = (task: Task) => {
      if (!hasFilters) return true;

      if (advFilters.statuses.length > 0) {
        if (!advFilters.statuses.includes(task.status || "todo")) return false;
      }

      if (advFilters.assignees.length > 0) {
        const res = resources.find((r) => r.id === task.resourceId);
        const assigneeName = res ? res.name : "未設定";
        if (!advFilters.assignees.includes(assigneeName)) return false;
      }

      if (advFilters.periodMode !== "all") {
        const tStart = task.manualStartDate || task.earlyStart || task.startDate;
        const tEnd = task.manualEndDate || task.earlyFinish || task.endDate;
        if (!tStart || !tEnd) return false;

        const start = new Date(tStart);
        const end = new Date(tEnd);
        const today = new Date();
        today.setHours(0, 0, 0, 0);

        if (advFilters.periodMode === "today") {
          if (start > today || end < today) return false;
        } else if (advFilters.periodMode === "this_week") {
          const getStartOfWeek = (d: Date) => {
            const nd = new Date(d);
            const day = nd.getDay();
            const diff = nd.getDate() - day + (day === 0 ? -6 : 1);
            nd.setDate(diff);
            nd.setHours(0, 0, 0, 0);
            return nd;
          };
          const weekStart = getStartOfWeek(today);
          const weekEnd = new Date(weekStart);
          weekEnd.setDate(weekEnd.getDate() + 6);
          weekEnd.setHours(23, 59, 59, 999);
          if (start > weekEnd || end < weekStart) return false;
        } else if (advFilters.periodMode === "last_week") {
          const getStartOfWeek = (d: Date) => {
            const nd = new Date(d);
            const day = nd.getDay();
            const diff = nd.getDate() - day + (day === 0 ? -6 : 1);
            nd.setDate(diff);
            nd.setHours(0, 0, 0, 0);
            return nd;
          };
          const thisWeekStart = getStartOfWeek(today);
          const lastWeekStart = new Date(thisWeekStart);
          lastWeekStart.setDate(lastWeekStart.getDate() - 7);
          const lastWeekEnd = new Date(lastWeekStart);
          lastWeekEnd.setDate(lastWeekEnd.getDate() + 6);
          lastWeekEnd.setHours(23, 59, 59, 999);
          if (start > lastWeekEnd || end < lastWeekStart) return false;
        } else if (advFilters.periodMode === "this_month") {
          const monthStart = new Date(today.getFullYear(), today.getMonth(), 1);
          const monthEnd = new Date(today.getFullYear(), today.getMonth() + 1, 0, 23, 59, 59, 999);
          if (start > monthEnd || end < monthStart) return false;
        } else if (advFilters.periodMode === "last_month") {
          const monthStart = new Date(today.getFullYear(), today.getMonth() - 1, 1);
          const monthEnd = new Date(today.getFullYear(), today.getMonth(), 0, 23, 59, 59, 999);
          if (start > monthEnd || end < monthStart) return false;
        } else if (advFilters.periodMode === "custom") {
          if (advFilters.periodStart) {
            const cStart = new Date(advFilters.periodStart);
            if (end < cStart) return false;
          }
          if (advFilters.periodEnd) {
            const cEnd = new Date(advFilters.periodEnd);
            cEnd.setHours(23, 59, 59, 999);
            if (start > cEnd) return false;
          }
        }
      }

      return true;
    };

    const matchMap = new Map<string, boolean>();
    if (hasFilters) {
      const computeMatch = (taskId: string): boolean => {
        if (matchMap.has(taskId)) return matchMap.get(taskId)!;
        const t = tasks.find((x) => x.id === taskId);
        if (!t) return false;
        const children = tasks.filter(
          (x) =>
            x.parentId === taskId &&
            x.type !== "project_buffer" &&
            x.type !== "feeding_buffer",
        );
        let matched = false;
        if (children.length > 0) {
          for (const child of children) {
            if (computeMatch(child.id)) {
              matched = true;
            }
          }
        } else {
          matched = isMatch(t);
        }
        matchMap.set(taskId, matched);
        return matched;
      };
      tasks.forEach((t) => {
        if (t.type !== "project_buffer" && t.type !== "feeding_buffer") {
          computeMatch(t.id);
        }
      });
    }

    const result: { task: Task; depth: number; index: number }[] = [];
    let counter = 0;

    const traverse = (parentId: string | undefined, depth: number) => {
      const children = tasks.filter(
        (t) =>
          t.parentId === parentId &&
          t.type !== "project_buffer" &&
          t.type !== "feeding_buffer",
      );
      for (const child of children) {
        if (hasFilters) {
          if (matchMap.get(child.id)) {
            result.push({ task: child, depth, index: counter++ });
            traverse(child.id, depth + 1);
          }
        } else {
          result.push({ task: child, depth, index: counter++ });
          if (child.isExpanded) {
            traverse(child.id, depth + 1);
          }
        }
      }
    };
    traverse(undefined, 0);
    return result;
  }, [tasks, resources, advFilters, hasFilters]);

  const handleUpdate = useCallback(
    (id: string, updates: Partial<Task>) => {
      updateTask(id, updates);
    },
    [updateTask],
  );

  const handleIndent = (task: Task) => {
    const siblings = useStore.getState().tasks.filter((t) => t.parentId === task.parentId);
    const myIndex = siblings.findIndex((t) => t.id === task.id);
    if (myIndex > 0) {
      const prevSibling = siblings[myIndex - 1];
      updateTask(task.id, { parentId: prevSibling.id });
      updateTask(prevSibling.id, { isExpanded: true });
    }
  };

  const handleOutdent = (task: Task) => {
    if (task.parentId) {
      const parent = useStore.getState().tasks.find((t) => t.id === task.parentId);
      if (parent) {
        updateTask(task.id, { parentId: parent.parentId });
      }
    }
  };

  const [editingCell, setEditingCell] = useState<{
    r: number;
    c: number;
  } | null>(null);

  const [durationInitialText, setDurationInitialText] = useState<string | null>(null);
  const beginEditing = useCallback((cell: { r: number; c: number }, initialText: string | null = null) => {
    // 文字キー以外の開始では、前の編集の初期入力を必ず捨てる。
    setDurationInitialText(initialText);
    setEditingCell(cell);
  }, []);
  const endEditing = useCallback(() => {
    setDurationInitialText(null);
    setEditingCell(null);
  }, []);
  const [insertedTaskId, setInsertedTaskId] = useState<string | null>(null);

  useEffect(() => {
    if (!insertedTaskId) return;
    const item = visibleTasks.find(({ task }) => task.id === insertedTaskId);
    const c = columns.filter((column) => column.visible).findIndex((column) => column.id === "name");
    if (item && c >= 0) {
      const cell = { r: item.index, c };
      setSelectionStart(cell);
      setSelectionEnd(cell);
      beginEditing(cell);
    }
    setInsertedTaskId(null);
  }, [insertedTaskId, visibleTasks, columns, beginEditing]);

  const wbsEditingTask = editingCell
    ? visibleTasks.find((item) => item.index === editingCell.r)?.task
    : undefined;
  const wbsEditingColumn = editingCell
    ? columns.filter((column) => column.visible)[editingCell.c]?.id
    : undefined;
  const wbsEditingFields = wbsEditingColumn
    ? taskFieldsForEditor("wbs", wbsEditingColumn)
    : [];
  const wbsEditingFieldsKey = wbsEditingFields.join(",");
  const wbsEditingTaskId = wbsEditingTask?.id;

  useEffect(() => {
    if (!wbsEditingTaskId || !wbsEditingFieldsKey) return;
    const fields = wbsEditingFieldsKey.split(",");
    fields.forEach((field) =>
      useStore.getState().beginSharedEditing("task", wbsEditingTaskId, field),
    );
    return () => {
      fields.forEach((field) =>
        useStore.getState().endSharedEditing("task", wbsEditingTaskId, field),
      );
    };
  }, [wbsEditingTaskId, wbsEditingFieldsKey]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTableSectionElement>) => {
    const target = e.target as HTMLElement;
    const closest = target.closest("[data-row][data-col]") as HTMLElement;
    if (!closest) return;
    const rowStr = closest.dataset.row;
    const colStr = closest.dataset.col;
    if (!rowStr || !colStr) return;

    const row = parseInt(rowStr, 10);
    const col = parseInt(colStr, 10);

    const isEditing = editingCell?.r === row && editingCell?.c === col;

    if (isEditing) {
      if (e.key === "Enter" || e.key === "Tab") {
        if (e.nativeEvent.isComposing) return;
        e.preventDefault();
        // blurで確定する欄を、アンマウントする前に保存する。
        if (target instanceof HTMLInputElement || target instanceof HTMLSelectElement) target.blur();
        endEditing();
        const nextRow = e.key === "Enter" ? row + 1 : row;
        const nextCol = e.key === "Tab" ? Math.max(0, col + (e.shiftKey ? -1 : 1)) : col;
        setSelectionStart({ r: nextRow, c: nextCol });
        setSelectionEnd({ r: nextRow, c: nextCol });
        setTimeout(() => {
          const nextEl = document.querySelector(
            `[data-row="${nextRow}"][data-col="${nextCol}"]`,
          ) as HTMLElement;
          if (nextEl) {
            nextEl.focus({ preventScroll: true });
            const scrollContainer = nextEl.closest(
              ".overflow-auto",
            ) as HTMLElement;
            if (scrollContainer) {
              const rect = nextEl.getBoundingClientRect();
              const containerRect = scrollContainer.getBoundingClientRect();
              const headerHeight = 50;
              const footerHeight = 50;
              if (rect.top < containerRect.top + headerHeight) {
                scrollContainer.scrollTop -=
                  containerRect.top + headerHeight - rect.top;
              } else if (rect.bottom > containerRect.bottom - footerHeight) {
                scrollContainer.scrollTop +=
                  rect.bottom - (containerRect.bottom - footerHeight);
              }
            }
          }
        }, 0);
      } else if (e.key === "Escape") {
        if (e.nativeEvent.isComposing) return;
        e.preventDefault();
        target.dataset.discardDraft = "true";
        if (target instanceof HTMLInputElement || target instanceof HTMLSelectElement) target.blur();
        endEditing();
        setTimeout(() => {
          const el = document.querySelector(
            `[data-row="${row}"][data-col="${col}"]`,
          ) as HTMLElement;
          if (el) el.focus();
        }, 0);
      }
      return;
    }

    // 行追加欄など、editingCellを持たない入力要素の標準キー操作も保つ。
    if (target.closest("input, textarea, select") || target.isContentEditable) return;

    // 行操作はセル自体にフォーカスがあるときだけ処理する。
    if (target === closest && !e.nativeEvent.isComposing) {
      const selectedRows = visibleTasks.filter(({ index }) =>
        index >= (activeRect?.top ?? row) && index <= (activeRect?.bottom ?? row));
      const selectedTopmostTasks = selectTopmostTasks(
        useStore.getState().tasks,
        selectedRows.map(({ task }) => task.id),
      );
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key === "Enter") {
        e.preventDefault();
        const current = visibleTasks[row]?.task;
        if (!current) return;
        const beforeIds = new Set(useStore.getState().tasks.map((task) => task.id));
        addTask({ name: "新しいタスク", duration: 8, parentId: current.parentId, type: "regular" });
        const added = useStore.getState().tasks.find((task) => !beforeIds.has(task.id));
        if (added) {
          useStore.getState().reorderTask(added.id, current.id, "after");
          setInsertedTaskId(added.id);
        }
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key === "-") {
        e.preventDefault();
        selectedRows.forEach(({ task }) => deleteTask(task.id));
        return;
      }
      if (e.altKey && e.shiftKey && (e.key === "ArrowRight" || e.key === "ArrowLeft")) {
        e.preventDefault();
        selectedTopmostTasks.forEach((task) => {
          const current = useStore.getState().tasks.find((item) => item.id === task.id);
          if (current) {
            if (e.key === "ArrowRight") handleIndent(current);
            else handleOutdent(current);
          }
        });
        return;
      }
      if (e.key === "Delete" || e.key === "Backspace") {
        e.preventDefault();
        const visibleCols = columns.filter((column) => column.visible);
        const ids = visibleCols.slice(activeRect?.left ?? col, (activeRect?.right ?? col) + 1).map((column) => column.id);
        selectedRows.forEach(({ task }) => {
          if (tasks.some((item) => item.parentId === task.id)) return;
          const updates = getWbsClearUpdates(ids, task);
          if (Object.keys(updates).length) updateTask(task.id, updates);
        });
        return;
      }
    }

    let nextRow = row;
    let nextCol = col;
    let handled = false;

    if (e.key === "ArrowDown") {
      nextRow = row + 1;
      handled = true;
    } else if (e.key === "ArrowUp") {
      nextRow = Math.max(0, row - 1);
      handled = true;
    } else if (e.key === "ArrowRight") {
      nextCol = col + 1;
      handled = true;
    } else if (e.key === "ArrowLeft") {
      nextCol = Math.max(0, col - 1);
      handled = true;
    } else if (e.key === "Enter") {
      e.preventDefault();
      const visibleCols = columns.filter((c) => c.visible);
      const taskObj = visibleTasks[row]?.task;
      const isParentRow = taskObj
        ? tasks.some((t) => t.parentId === taskObj.id)
        : false;
      const colId = visibleCols[col]?.id;
      if (colId !== "actualDuration" && (!isParentRow || colId === "name")) {
        beginEditing({ r: row, c: col });
      }
      return;
    } else if (e.key === "Tab") {
      if (e.shiftKey) {
        nextCol = Math.max(0, col - 1);
      } else {
        nextCol = col + 1;
      }
      handled = true;
    } else if (e.key.length === 1 && !e.metaKey && !e.ctrlKey && !e.altKey) {
      const visibleCols = columns.filter((c) => c.visible);
      const taskObj = visibleTasks[row]?.task;
      const isParentRow = taskObj
        ? tasks.some((t) => t.parentId === taskObj.id)
        : false;
      const colId = visibleCols[col]?.id;
      if (colId !== "actualDuration" && (!isParentRow || colId === "name")) {
        const isDurationColumn = colId === "duration" || colId === "remainingDuration";
        if (isDurationColumn) e.preventDefault();
        beginEditing({ r: row, c: col }, isDurationColumn ? e.key : null);
      }
      return; // allow the keydown to propagate and perhaps type the character (may require deeper wiring, but mostly works)
    }

    if (handled) {
      e.preventDefault();
      if (e.shiftKey && e.key.startsWith("Arrow")) {
        setSelectionEnd({ r: nextRow, c: nextCol });
        if (!selectionStart) setSelectionStart({ r: row, c: col });
      } else {
        setSelectionStart({ r: nextRow, c: nextCol });
        setSelectionEnd({ r: nextRow, c: nextCol });
      }
      setTimeout(() => {
        let actualNextRow = nextRow;
        // Skip over rows that might not have the focusable element rendered (very rare if we make all focusable, but safe)
        let nextEl = document.querySelector(
          `[data-row="${actualNextRow}"][data-col="${nextCol}"]`,
        ) as HTMLElement;
        while (!nextEl && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
          if (e.key === "ArrowDown") actualNextRow++;
          else actualNextRow--;
          if (actualNextRow < 0 || actualNextRow > visibleTasks.length + 10)
            break;
          nextEl = document.querySelector(
            `[data-row="${actualNextRow}"][data-col="${nextCol}"]`,
          ) as HTMLElement;
        }
        if (nextEl) {
          nextEl.focus({ preventScroll: true });
          const scrollContainer = nextEl.closest(
            ".overflow-auto",
          ) as HTMLElement;
          if (scrollContainer) {
            const rect = nextEl.getBoundingClientRect();
            const containerRect = scrollContainer.getBoundingClientRect();
            const headerHeight = 50;
            const footerHeight = 50;
            if (rect.top < containerRect.top + headerHeight) {
              scrollContainer.scrollTop -=
                containerRect.top + headerHeight - rect.top;
            } else if (rect.bottom > containerRect.bottom - footerHeight) {
              scrollContainer.scrollTop +=
                rect.bottom - (containerRect.bottom - footerHeight);
            }
          }
        }
      }, 0);
    }
  };

  const parsePastedValue = (
    colId: string,
    valStr: string,
    updates: Partial<Task>,
    task?: Task,
  ) => {
    if (!valStr && valStr !== "") return;
    switch (colId) {
      case "name":
        updates.name = valStr;
        break;
      case "duration": {
        const value = parseDurationInput(valStr, workingHoursPerDay);
        if (value !== null) updates.duration = value;
        break;
      }
      case "actualDuration":
        updates.actualDuration = valStr === "" ? undefined : Number(valStr);
        break;
      case "remainingDuration": {
        const value = parseDurationInput(valStr, workingHoursPerDay, { allowZero: true });
        if (valStr !== "" && value !== null) updates.remainingDuration = value;
        break;
      }
      case "startDate":
        updates.manualStartDate = parseDateString(valStr);
        break;
      case "endDate":
        updates.manualEndDate = parseEndDateString(valStr);
        break;
      case "predecessors":
        if (valStr) {
          const parts = valStr
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean);
          const ids = parts
            .map((p) => taskIdByWbsNo.get(p))
            .filter(Boolean) as string[];
          updates.predecessors = ids;
        } else {
          updates.predecessors = [];
        }
        break;
      case "progress":
        updates.progress = Number(valStr) || 0;
        break;
      case "status": {
        const status = resolveStatusPaste(valStr);
        if (status !== null) {
          updates.status = status;
          updates.progress = resolveProgressForStatus(
            status,
            task?.progress ?? 0,
          );
        }
        break;
      }
      case "assignee": {
        const resourceId = resolveAssigneePaste(valStr, resources);
        if (resourceId !== null) updates.resourceId = resourceId;
        break;
      }
    }
    // 空の残工数は、全列の更新値が揃ってから計算する。
    return colId === "remainingDuration" && valStr === "";
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLTableSectionElement>) => {
    const target = e.target as HTMLElement;

    if (target.tagName === "INPUT" || target.tagName === "SELECT") {
      const text = e.clipboardData.getData("text");
      // If it's a single cell value without tabs or newlines, let native paste handle it
      if (text && !text.includes("\n") && !text.includes("\t")) {
        return;
      }
    }

    let rowStr = target.dataset.row;
    let colStr = target.dataset.col;
    if (!rowStr && activeRect) {
      rowStr = String(activeRect.top);
      colStr = String(activeRect.left);
    }
    if (!rowStr) return;

    const currentRowIndex = parseInt(rowStr, 10);
    const currentColIndex = parseInt(colStr || "0", 10);

    const text = e.clipboardData.getData("text");
    if (!text) return;

    if (/[\t\r\n]/.test(text)) {
      e.preventDefault();
      // blurで確定する先行タスク欄や追加欄も、古い入力を送らずに閉じる。
      target.dataset.discardDraft = "true";
      endEditing();
      if (target instanceof HTMLInputElement || target instanceof HTMLSelectElement) target.blur();
      const cell = { r: currentRowIndex, c: currentColIndex };
      const tableBody = e.currentTarget;
      setSelectionStart(cell);
      setSelectionEnd(cell);
      setTimeout(() => {
        const cellElement = tableBody.querySelector<HTMLElement>(
          `[data-row="${cell.r}"][data-col="${cell.c}"]`,
        );
        cellElement?.focus({ preventScroll: true });
      }, 0);
    }

    let rows = text.split("\n").map((r) => r.split("\t"));
    if (
      rows.length > 0 &&
      rows[rows.length - 1].length === 1 &&
      rows[rows.length - 1][0] === ""
    ) {
      rows.pop();
    }

    const visibleCols = columns.filter((c) => c.visible);

    if (
      rows.length === 1 &&
      rows[0].length === 1 &&
      activeRect &&
      (activeRect.bottom > activeRect.top || activeRect.right > activeRect.left)
    ) {
      e.preventDefault();
      const valTrimmed = rows[0][0].trim();
      for (let r = activeRect.top; r <= activeRect.bottom; r++) {
        const task = visibleTasks[r]?.task;
        if (!task || tasks.some((t) => t.parentId === task.id)) continue;
        const updates: Partial<Task> = {};
        let resetRemaining = false;
        for (let c = activeRect.left; c <= activeRect.right; c++) {
          const colId = visibleCols[c]?.id;
          if (colId) resetRemaining = parsePastedValue(colId, valTrimmed, updates, task) || resetRemaining;
        }
        if (resetRemaining) Object.assign(updates, getWbsClearUpdates(["remainingDuration"], task, updates));
        if (Object.keys(updates).length > 0) updateTask(task.id, updates);
      }
      return;
    }

    e.preventDefault();

    const parentId = visibleTasks[currentRowIndex]?.task?.parentId;
    const newTasksToAdd: Partial<Task>[] = [];

    rows.forEach((cols, rIndex) => {
      if (
        !cols ||
        cols.length === 0 ||
        (cols.length === 1 && cols[0].trim() === "")
      )
        return;

      const targetWbsRow = visibleTasks[currentRowIndex + rIndex];

      if (targetWbsRow) {
        const task = targetWbsRow.task;
        if (tasks.some((t) => t.parentId === task.id)) return;
        const updates: Partial<Task> = {};
        let resetRemaining = false;

        cols.forEach((val, cIndex) => {
          const valTrimmed = val.trim();
          const actualCol = currentColIndex + cIndex;
          const colId = visibleCols[actualCol]?.id;
          if (colId) resetRemaining = parsePastedValue(colId, valTrimmed, updates, task) || resetRemaining;
        });

        if (resetRemaining) Object.assign(updates, getWbsClearUpdates(["remainingDuration"], task, updates));
        if (Object.keys(updates).length > 0) {
          updateTask(task.id, updates);
        }
      } else {
        const updates: Partial<Task> = { name: "新規タスク", duration: 8 };
        let resetRemaining = false;

        cols.forEach((val, cIndex) => {
          let valTrimmed = val.trim();
          const actualCol = currentColIndex + cIndex;
          const colId = visibleCols[actualCol]?.id;
          if (colId) resetRemaining = parsePastedValue(colId, valTrimmed, updates) || resetRemaining;
        });

        if (resetRemaining) Object.assign(updates, getWbsClearUpdates(["remainingDuration"], { duration: 8 }, updates));
        newTasksToAdd.push({ ...updates, type: "regular", parentId });
      }
    });

    if (newTasksToAdd.length > 0) {
      addTasks(newTasksToAdd);
    }
  };

  const handleCopy = (e: React.ClipboardEvent) => {
    if (activeRect) {
      e.preventDefault();
      const visibleCols = columns.filter((c) => c.visible);
      let text = "";
      for (let r = activeRect.top; r <= activeRect.bottom; r++) {
        const rowData = [];
        const task = visibleTasks[r]?.task;
        if (!task) continue;
        for (let c = activeRect.left; c <= activeRect.right; c++) {
          const colId = visibleCols[c]?.id;
          let val = "";
          switch (colId) {
            case "name":
              val = task.name;
              break;
            case "duration":
              val = String(task.duration);
              break;
            case "actualDuration":
              val =
                task.actualDuration !== undefined
                  ? String(task.actualDuration)
                  : "";
              break;
            case "predecessors":
              val =
                task.predecessors
                  ?.map((pid) => wbsNumbers.get(pid))
                  .filter(Boolean)
                  .join(", ") || "";
              break;
            case "startDate":
              val = formatDate(
                task.manualStartDate || task.earlyStart || task.startDate,
              );
              break;
            case "endDate":
              val = formatEndDate(
                task.manualEndDate || task.earlyFinish || task.endDate,
              );
              break;
            case "progress":
              val = String(task.progress || 0);
              break;
            case "status":
              val = TASK_STATUS_LABEL[task.status];
              break;
            case "assignee":
              const assignee = resources.find(
                (rx) => rx.id === task.resourceId,
              );
              val = assignee ? assignee.name : "";
              break;
          }
          rowData.push(val);
        }
        text += rowData.join("\t") + "\n";
      }
      e.clipboardData.setData("text/plain", text);
    }
  };

  // Calculate Overall Totals
  const filteredLeafTasks = visibleTasks
    .map(vt => vt.task)
    .filter((t) => t.type === "regular" && !visibleTasks.some((vt) => vt.task.parentId === t.id));

  const totalDuration = filteredLeafTasks.reduce((acc, t) => acc + t.duration, 0);
  const totalActual = filteredLeafTasks.reduce((acc, t) => {
    const act =
      t.actualDuration !== undefined
        ? t.actualDuration
        : t.duration * ((t.progress || 0) / 100);
    return acc + act;
  }, 0);
  const totalExpected = filteredLeafTasks.reduce((acc, t) => {
    const act =
      t.actualDuration !== undefined
        ? t.actualDuration
        : t.duration * ((t.progress || 0) / 100);
    const rem =
      t.remainingDuration !== undefined
        ? t.remainingDuration
        : Math.max(0, t.duration - act);
    return acc + act + rem;
  }, 0);
  const totalRemaining = filteredLeafTasks.reduce((acc, t) => {
    const act =
      t.actualDuration !== undefined
        ? t.actualDuration
        : t.duration * ((t.progress || 0) / 100);
    const rem =
      t.remainingDuration !== undefined
        ? t.remainingDuration
        : Math.max(0, t.duration - act);
    return acc + rem;
  }, 0);

  const overallProgress = totalExpected > 0 ? Math.round((totalActual / totalExpected) * 100) : 0;

  return (
    <div className="flex flex-col h-full bg-white select-none relative"
      onMouseDownCapture={(e) => {
        // セルのmousedownが編集欄を取り除く前に下書きを確定する。
        const active = document.activeElement;
        if (active instanceof HTMLInputElement && (active.hasAttribute("data-duration-editor") || active.hasAttribute("data-blur-editor")) && active !== e.target) active.blur();
      }}
    >
      <div
        className={`flex-1 bg-slate-50/50 p-4 sm:p-6 pb-8 relative flex flex-col min-h-0 ${resizingColId ? "select-none pointer-events-none" : ""}`}
      >
        <div className="flex flex-col relative z-[100] shrink-0 mb-2">
          <div className="flex justify-between items-end w-full">
              {/* ステータス等フィルター (左側) */}
              <div className="relative shrink-0" ref={filterMenuRef}>
                <div className="flex items-center gap-2">
                  <div className="relative">
                    <button
                      onClick={() => setActiveMenu(activeMenu === "status" ? null : "status")}
                      className={`text-slate-600 hover:text-slate-900 px-3 py-1.5 rounded-md border ${advFilters.statuses.length > 0 ? "border-blue-500 bg-blue-50" : "border-slate-200 bg-white"} shadow-sm hover:bg-slate-50 transition-colors flex items-center gap-2 text-xs font-medium h-[32px]`}
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" /> ステータス {advFilters.statuses.length > 0 && `(${advFilters.statuses.length})`}
                    </button>
                    {activeMenu === "status" && (
                      <div className="absolute left-0 top-full mt-1 w-56 bg-white border border-slate-200 shadow-xl rounded-lg z-[100] p-2">
                        <div className="flex justify-between items-center mb-2 px-1">
                          <span className="text-xs font-bold text-slate-700">ステータス</span>
                          <button onClick={() => setAdvFilters(p => ({ ...p, statuses: [] }))} className="text-[10px] text-blue-600 hover:underline">クリア</button>
                        </div>
                        <div className="flex flex-col gap-1">
                          <button onClick={() => setAdvFilters(p => ({ ...p, statuses: ["todo", "in_progress", "on_hold"] }))} className="text-left px-2 py-1.5 text-xs text-blue-700 bg-blue-50 hover:bg-blue-100 rounded mb-1 font-medium">未完了のみ (Todo & 進行中 & 保留)</button>
                          {[
                            { id: "todo", label: "未着手" },
                            { id: "in_progress", label: "進行中" },
                            { id: "on_hold", label: "保留/待ち" },
                            { id: "done", label: "完了" },
                          ].map((s) => (
                            <label key={s.id} className="flex items-center gap-2 px-2 py-1.5 hover:bg-slate-50 rounded cursor-pointer">
                              <input type="checkbox" checked={advFilters.statuses.includes(s.id)} onChange={(e) => {
                                if (e.target.checked) setAdvFilters(p => ({ ...p, statuses: [...p.statuses, s.id] }));
                                else setAdvFilters(p => ({ ...p, statuses: p.statuses.filter(x => x !== s.id) }));
                              }} />
                              <span className="text-xs text-slate-700">{s.label}</span>
                            </label>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* 担当者 */}
                  <div className="relative">
                    <button
                      onClick={() => setActiveMenu(activeMenu === "assignee" ? null : "assignee")}
                      className={`text-slate-600 hover:text-slate-900 px-3 py-1.5 rounded-md border ${advFilters.assignees.length > 0 ? "border-blue-500 bg-blue-50" : "border-slate-200 bg-white"} shadow-sm hover:bg-slate-50 transition-colors flex items-center gap-2 text-xs font-medium h-[32px]`}
                    >
                      <User className="w-3.5 h-3.5" /> 担当者 {advFilters.assignees.length > 0 && `(${advFilters.assignees.length})`}
                    </button>
                    {activeMenu === "assignee" && (
                      <div className="absolute left-0 top-full mt-1 w-56 bg-white border border-slate-200 shadow-xl rounded-lg z-[100] p-2">
                        <div className="flex justify-between items-center mb-2 px-1">
                          <span className="text-xs font-bold text-slate-700">担当者</span>
                          <button onClick={() => setAdvFilters(p => ({ ...p, assignees: [] }))} className="text-[10px] text-blue-600 hover:underline">クリア</button>
                        </div>
                        <div className="flex flex-col gap-1 max-h-[40vh] overflow-y-auto">
                          {resources.map((r) => (
                            <label key={r.id} className="flex items-center gap-2 px-2 py-1.5 hover:bg-slate-50 rounded cursor-pointer">
                              <input type="checkbox" checked={advFilters.assignees.includes(r.name)} onChange={(e) => {
                                if (e.target.checked) setAdvFilters(p => ({ ...p, assignees: [...p.assignees, r.name] }));
                                else setAdvFilters(p => ({ ...p, assignees: p.assignees.filter(x => x !== r.name) }));
                              }} />
                              <span className="text-xs text-slate-700">{r.name}</span>
                            </label>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* 期間 */}
                  <div className="relative">
                    <button
                      onClick={() => setActiveMenu(activeMenu === "period" ? null : "period")}
                      className={`text-slate-600 hover:text-slate-900 px-3 py-1.5 rounded-md border ${advFilters.periodMode !== "all" ? "border-blue-500 bg-blue-50" : "border-slate-200 bg-white"} shadow-sm hover:bg-slate-50 transition-colors flex items-center gap-2 text-xs font-medium h-[32px]`}
                    >
                      <Calendar className="w-3.5 h-3.5" /> 期間 {advFilters.periodMode !== "all" && "(設定中)"}
                    </button>
                    {activeMenu === "period" && (
                      <div className="absolute left-0 top-full mt-1 w-64 bg-white border border-slate-200 shadow-xl rounded-lg z-[100] p-2">
                        <div className="flex flex-col gap-1 mb-2">
                          {[
                            { id: "all", label: "すべての期間" },
                            { id: "today", label: "今日" },
                            { id: "this_week", label: "今週" },
                            { id: "last_week", label: "先週" },
                            { id: "this_month", label: "今月" },
                            { id: "last_month", label: "先月" },
                            { id: "custom", label: "カスタム範囲" },
                          ].map((pm) => (
                            <button
                              key={pm.id}
                              onClick={() => setAdvFilters(p => ({ ...p, periodMode: pm.id as any }))}
                              className={`text-left px-2 py-1.5 text-xs rounded transition-colors ${advFilters.periodMode === pm.id ? "bg-blue-600 text-white font-medium" : "text-slate-700 hover:bg-slate-50"}`}
                            >
                              {pm.label}
                            </button>
                          ))}
                        </div>
                        {advFilters.periodMode === "custom" && (
                          <div className="border-t border-slate-100 pt-2 mt-1 px-1">
                            <div className="flex flex-col gap-2">
                              <div>
                                <label className="text-[10px] text-slate-500 mb-1 block">開始日以降</label>
                                <input type="date" className="w-full text-xs border border-slate-200 rounded px-2 py-1 outline-none" value={advFilters.periodStart} onChange={e => setAdvFilters(p => ({ ...p, periodStart: e.target.value }))} />
                              </div>
                              <div>
                                <label className="text-[10px] text-slate-500 mb-1 block">終了日以前</label>
                                <input type="date" className="w-full text-xs border border-slate-200 rounded px-2 py-1 outline-none" value={advFilters.periodEnd} onChange={e => setAdvFilters(p => ({ ...p, periodEnd: e.target.value }))} />
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {hasFilters && (
                    <button
                      onClick={() => setAdvFilters({ statuses: [], assignees: [], periodMode: "all", periodStart: "", periodEnd: "" })}
                      className="text-red-500 hover:text-red-700 px-2 py-1.5 rounded-md hover:bg-red-50 text-[11px] font-medium flex items-center gap-1 border border-transparent transition-colors ml-1"
                      title="すべてのフィルタをクリア"
                    >
                      <X className="w-3.5 h-3.5" />
                      フィルタ解除
                    </button>
                  )}
                </div>
              </div>

            <div className="flex items-center gap-3">
              <div className="relative shrink-0" ref={colMenuRef}>
                <button
                  onClick={() => setShowColSettings(!showColSettings)}
                  className="text-slate-600 hover:text-slate-900 px-3 py-1.5 rounded-md bg-white border border-slate-200 shadow-sm hover:bg-slate-50 transition-colors flex items-center gap-2 text-xs font-medium"
                  title="表示項目の設定"
                >
                  <Columns className="w-3.5 h-3.5" /> 表示項目
                </button>
                {showColSettings && (
                  <div className="absolute right-0 top-full mt-1 w-64 bg-white border border-slate-200 shadow-xl rounded-lg z-[100] p-3">
                  <div className="flex justify-between items-center border-b border-slate-100 pb-2 mb-2">
                    <h3 className="text-sm font-bold text-slate-800">項目の設定</h3>
                    <button
                      onClick={() => setShowColSettings(false)}
                      className="text-slate-400 hover:text-slate-600 rounded-md p-1 hover:bg-slate-100 transition-colors"
                    >
                      ✕
                    </button>
                  </div>
                  <div className="flex flex-col gap-1 max-h-[60vh] overflow-y-auto pr-1">
                    {columns.map((col, idx) => (
                      <div
                      key={col.id}
                      className={`flex items-center justify-between group p-1 rounded border border-transparent cursor-grab active:cursor-grabbing ${dragOverColId === col.id ? "bg-blue-50 border-blue-200 shadow-sm" : "hover:bg-slate-50"}`}
                      draggable
                      onDragStart={(e) => handleColDragStart(e, col.id)}
                      onDragOver={(e) => handleColDragOver(e, col.id)}
                      onDrop={(e) => handleColDrop(e, col.id)}
                      onDragEnter={(e) => {
                        if (draggedColId) {
                          e.preventDefault();
                          setDragOverColId(col.id);
                        }
                      }}
                      onDragEnd={handleColDragEnd}
                    >
                      <div className="flex items-center gap-1.5 flex-1">
                        <GripVertical className="w-3.5 h-3.5 text-slate-300 group-hover:text-slate-400" />
                        <label className="flex items-center gap-2 cursor-pointer flex-1">
                          <input
                            type="checkbox"
                            checked={col.visible}
                            onChange={(e) => {
                              const newCols = [...columns];
                              newCols[idx].visible = e.target.checked;
                              setColumns(newCols);
                            }}
                            disabled={col.id === "name"}
                            className="accent-blue-500 rounded cursor-pointer"
                          />
                          <span
                            className={`text-sm select-none ${col.id === "name" ? "text-slate-400" : "text-slate-700"}`}
                          >
                            {col.label}
                          </span>
                        </label>
                      </div>
                      <div className="flex items-center opacity-0 group-hover:opacity-100 transition-opacity">
                        <button
                          disabled={idx === 0}
                          onClick={() => moveColumn(idx, "up")}
                          className="p-0.5 text-slate-400 hover:text-blue-600 disabled:opacity-30"
                        >
                          <ArrowUp className="w-4 h-4" />
                        </button>
                        <button
                          disabled={idx === columns.length - 1}
                          onClick={() => moveColumn(idx, "down")}
                          className="p-0.5 text-slate-400 hover:text-blue-600 disabled:opacity-30"
                        >
                          <ArrowDown className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
            </div>
            </div>
          </div>
        </div>
        <div className="bg-white rounded-xl shadow-sm border border-slate-200 flex-1 overflow-hidden flex flex-col min-h-0">
          <div className="flex-1 overflow-auto hide-scrollbar relative">
            <div className="inline-block min-w-full align-top">
              <table
                className="text-left border-separate border-spacing-0 min-w-full table-fixed wbs-table-container select-none"
                style={{ width: "max-content" }}
              >
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500 font-bold sticky top-0 z-[60]">
              <th className="p-0 border-r border-slate-200 sticky left-0 z-[70] bg-slate-100 w-12 min-w-[48px] max-w-[48px] shadow-[1px_0_0_0_#e2e8f0]">
                <div className="flex items-center justify-center h-full min-h-[32px] px-2 text-center">No.</div>
              </th>
              {columns
                .filter((c) => c.visible)
                .map((col) => {
                  const stickyInfo = stickyColumns.get(col.id);
                  return (
                  <th
                    key={col.id}
                    className={`p-0 border-r border-slate-200 ${dragOverColId === col.id ? "bg-blue-100 border-l-2 border-l-blue-400" : ""} ${stickyInfo?.isSticky ? "sticky z-[60] bg-slate-100 shadow-[1px_0_0_0_#e2e8f0]" : "relative"}`}
                    style={{
                      width: col.width,
                      minWidth: col.width,
                      maxWidth: col.width,
                      left: stickyInfo?.isSticky ? stickyInfo.left : undefined,
                    }}
                  >
                    <div className="flex flex-col h-full relative">
                      <div
                        draggable
                        onDragStart={(e) => handleColDragStart(e, col.id)}
                        onDragOver={(e) => handleColDragOver(e, col.id)}
                        onDrop={(e) => handleColDrop(e, col.id)}
                        onDragEnter={(e) => {
                          if (draggedColId) {
                            e.preventDefault();
                            setDragOverColId(col.id);
                          }
                        }}
                        onDragEnd={handleColDragEnd}
                        className="flex justify-between items-center w-full p-2 px-3 cursor-grab active:cursor-grabbing group/th min-h-[32px]"
                      >
                        <span
                          className={`truncate flex-1 ${["duration", "actualDuration"].includes(col.id) ? "text-right" : "text-center"}`}
                        >
                          {col.label}
                        </span>
                      </div>
                      <div
                        onMouseDown={(e) =>
                          handleColResizeStart(e, col.id, col.width)
                        }
                        className="absolute right-0 top-0 bottom-0 w-[5px] cursor-col-resize hover:bg-blue-400 active:bg-blue-600 z-30"
                        style={{ transform: "translateX(2px)" }}
                      />
                    </div>
                  </th>
                  );
                })}
              <th className="p-0 border-b border-slate-200 w-full min-w-[40px]" />
            </tr>
          </thead>
          <tbody
            onKeyDown={handleKeyDown}
            onPaste={handlePaste}
            onCopy={handleCopy}
            className={resizingColId ? "pointer-events-auto" : ""}
          >
            {visibleTasks.map(({ task, depth, index }) => {
              const children = tasks.filter((t) => t.parentId === task.id);
              const isParent = children.length > 0;

              // Can indent if it has a previous sibling
              const siblings = tasks.filter(
                (t) => t.parentId === task.parentId,
              );
              const myIndex = siblings.findIndex((t) => t.id === task.id);
              const canIndent = myIndex > 0;
              const canOutdent = !!task.parentId;

              let dragClass = "";
              if (dragOverId === task.id) {
                if (dropPosition === "before")
                  dragClass = "[&>td]:shadow-[inset_0_2px_0_0_#3b82f6]";
                else if (dropPosition === "after")
                  dragClass = "[&>td]:shadow-[inset_0_-2px_0_0_#3b82f6]";
                else if (dropPosition === "inside")
                  dragClass =
                    "[&>td]:bg-blue-100/50 [&>td]:shadow-[inset_0_0_0_2px_#3b82f6] relative z-10";
              }
              if (draggingIds.includes(task.id)) {
                dragClass += " opacity-60 bg-blue-50/40 [&>td]:shadow-[inset_0_0_0_1px_#93c5fd] border-dashed border-blue-200 relative z-20";
              }

              return (
                <tr
                  key={`${task.id}-${index}`}
                  className={`border-b border-slate-100 hover:bg-blue-50/30 transition-colors group ${isParent ? "bg-slate-50/60" : ""} ${dragClass} ${activeRect && index >= activeRect.top && index <= activeRect.bottom ? "bg-blue-50/20" : ""}`}
                  onDragOver={(e) => handleDragOver(e, task.id)}
                  onDragLeave={handleDragLeave}
                  onDrop={(e) => handleDrop(e, task.id)}
                >
                  <td className={`p-0 border-r border-slate-100 sticky left-0 z-[55] ${isParent ? "bg-slate-50" : "bg-white"} group-hover:bg-blue-50 text-center text-xs text-slate-400 font-mono shadow-[1px_0_0_0_#f1f5f9]`}>
                    {wbsNumbers.get(task.id)}
                  </td>
                  {columns
                    .filter((c) => c.visible)
                    .map((col, cIndex) => {
                      const stickyInfo = stickyColumns.get(col.id);
                      const bgClass = isParent ? "bg-slate-50" : "bg-white";
                      const isSticky = stickyInfo?.isSticky;
                      const stickyClass = isSticky
                        ? `sticky ${bgClass} group-hover:bg-blue-50 shadow-[1px_0_0_0_#f1f5f9]`
                        : "relative bg-transparent";
                      const isSelected =
                        activeRect &&
                        index >= activeRect.top &&
                        index <= activeRect.bottom &&
                        cIndex >= activeRect.left &&
                        cIndex <= activeRect.right;
                      const baseZ = isSticky ? (isSelected ? "z-[45]" : "z-40") : (isSelected ? "z-20" : "");
                      const cellClass = `p-0 border-r border-slate-100 ${stickyClass} ${baseZ} ${isSelected ? "bg-blue-100/40 ring-2 ring-inset ring-blue-500/60" : ""}`;
                      const cellStyle = { left: isSticky ? stickyInfo.left : undefined };
                      switch (col.id) {
                        case "name":
                          return (
                            <td
                              key={col.id}
                              className={cellClass}
                              style={cellStyle}
                              onMouseDown={(e) => {
                                if (
                                  editingCell?.r !== index ||
                                  editingCell?.c !== cIndex
                                ) {
                                  handleCellMouseDown(e, index, cIndex);
                                  endEditing();
                                  setTimeout(() => {
                                    const el = document.querySelector(
                                      `[data-row="${index}"][data-col="${cIndex}"]`,
                                    ) as HTMLElement;
                                    if (el) el.focus();
                                  }, 0);
                                }
                              }}
                              onDoubleClick={() => {
                                if (!isParent || col.id === "name")
                                  beginEditing({ r: index, c: cIndex });
                              }}
                              onMouseEnter={(e) =>
                                handleCellMouseEnter(e, index, cIndex)
                              }
                            >
                              <div
                                className="flex items-center w-full h-full min-h-[30px]"
                                style={{ paddingLeft: `${depth * 20}px` }}
                              >
                                <div
                                  draggable
                                  onDragStart={(e) =>
                                    handleDragStart(e, task.id, index)
                                  }
                                  onDragEnd={handleDragEnd}
                                  className="w-5 flex shrink-0 cursor-grab active:cursor-grabbing opacity-30 group-hover:opacity-100 transition-opacity text-slate-400 group-hover:text-blue-500 pr-1"
                                  title="ドラッグして移動"
                                >
                                  <GripVertical className="w-4 h-4" />
                                </div>
                                <div className="w-5 flex shrink-0 justify-center h-full items-center">
                                  {isParent ? (
                                    <button
                                      onClick={() =>
                                        handleUpdate(task.id, {
                                          isExpanded: !task.isExpanded,
                                        })
                                      }
                                      className="p-0.5 text-slate-400 hover:text-slate-800 rounded transition-colors"
                                      tabIndex={-1}
                                    >
                                      {task.isExpanded ? (
                                        <ChevronDown className="w-3.5 h-3.5" />
                                      ) : (
                                        <ChevronRight className="w-3.5 h-3.5" />
                                      )}
                                    </button>
                                  ) : (
                                    <div className="w-1 h-1 rounded-full bg-slate-300 mr-2" />
                                  )}
                                </div>
                                {editingCell?.r === index &&
                                editingCell?.c === cIndex ? (
                                  <input
                                    type="text"
                                    data-row={index}
                                    data-col={cIndex}
                                    autoFocus
                                    onFocus={(e) => e.target.select()}
                                    onBlur={() => endEditing()}
                                    className={`bg-white ring-1 ring-blue-500 outline-none px-1.5 py-1 min-h-[30px] h-full w-full flex-1 transition-all ${isParent ? "font-bold text-slate-800 text-sm" : "font-medium text-slate-600 text-sm"}`}
                                    value={task.name}
                                    onChange={(e) =>
                                      handleUpdate(task.id, {
                                        name: e.target.value,
                                      })
                                    }
                                  />
                                ) : (
                                  <div
                                    data-row={index}
                                    data-col={cIndex}
                                    tabIndex={0}
                                    className={`bg-transparent outline-none focus:ring-1 focus:ring-inset focus:ring-blue-400 px-1.5 py-1 min-h-[30px] flex items-center w-full flex-1 truncate select-none ${isParent ? "font-bold text-slate-800 text-sm" : "font-medium text-slate-600 text-sm"}`}
                                  >
                                    {task.name}
                                    <ConflictIndicator entityId={task.id} field="name" />
                                  </div>
                                )}
                              </div>
                            </td>
                          );
                        case "duration":
                          return (
                            <td
                              key={col.id}
                              className={cellClass}
                              style={cellStyle}
                              onMouseDown={(e) => {
                                if (
                                  editingCell?.r !== index ||
                                  editingCell?.c !== cIndex
                                ) {
                                  handleCellMouseDown(e, index, cIndex);
                                  endEditing();
                                  setTimeout(() => {
                                    const el = document.querySelector(
                                      `[data-row="${index}"][data-col="${cIndex}"]`,
                                    ) as HTMLElement;
                                    if (el) el.focus();
                                  }, 0);
                                }
                              }}
                              onDoubleClick={() => {
                                beginEditing({ r: index, c: cIndex });
                              }}
                              onMouseEnter={(e) =>
                                handleCellMouseEnter(e, index, cIndex)
                              }
                            >
                              <div className="flex justify-end w-full h-full min-h-[30px]">
                                {!isParent ? (
                                  editingCell?.r === index &&
                                  editingCell?.c === cIndex ? (
                                    <DurationEditor
                                      task={task}
                                      field="duration"
                                      row={index}
                                      col={cIndex}
                                      hoursPerDay={workingHoursPerDay}
                                      initialText={durationInitialText}
                                      onCommit={handleUpdate}
                                      onFinish={() => endEditing()}
                                    />
                                  ) : (
                                    <div
                                      data-row={index}
                                      data-col={cIndex}
                                      tabIndex={0}
                                      className="w-full h-full min-h-[30px] bg-transparent outline-none focus:ring-1 focus:ring-inset focus:ring-blue-400 px-2 py-1 text-right font-mono text-sm text-slate-600 truncate"
                                    >
                                      {task.duration}
                                    </div>
                                  )
                                ) : (
                                  <div
                                    data-row={index}
                                    data-col={cIndex}
                                    tabIndex={0}
                                    className="w-full outline-none focus:ring-1 focus:ring-inset focus:ring-blue-400 text-right px-2 py-1 font-mono text-sm text-slate-600 font-bold"
                                  >
                                    {task.duration}
                                  </div>
                                )}
                              </div>
                            </td>
                          );
                        case "actualDuration":
                          return (
                            <td
                              key={col.id}
                              className={cellClass}
                              style={cellStyle}
                              onMouseDown={(e) => {
                                if (
                                  editingCell?.r !== index ||
                                  editingCell?.c !== cIndex
                                ) {
                                  handleCellMouseDown(e, index, cIndex);
                                  endEditing();
                                  setTimeout(() => {
                                    const el = document.querySelector(
                                      `[data-row="${index}"][data-col="${cIndex}"]`,
                                    ) as HTMLElement;
                                    if (el) el.focus();
                                  }, 0);
                                }
                              }}
                              onDoubleClick={() => {
                                /* noop for actualDuration */
                              }}
                              onMouseEnter={(e) =>
                                handleCellMouseEnter(e, index, cIndex)
                              }
                            >
                              <div className="flex justify-end w-full h-full min-h-[30px]">
                                {
                                  /* Read-only actualDuration */
                                  <div
                                    data-row={index}
                                    data-col={cIndex}
                                    tabIndex={0}
                                    className="w-full h-full min-h-[30px] bg-slate-50/50 outline-none focus:ring-1 focus:ring-inset focus:ring-blue-400 px-2 py-1 text-right font-mono text-sm text-slate-600 truncate cursor-not-allowed"
                                  >
                                    {task.actualDuration === undefined &&
                                    !isParent
                                      ? ""
                                      : Math.round(
                                          (task.actualDuration !== undefined
                                            ? task.actualDuration
                                            : 0) * 10,
                                        ) / 10}
                                  </div>
                                }
                              </div>
                            </td>
                          );
                        case "remainingDuration":
                          return (
                            <td
                              key={col.id}
                              className={cellClass}
                              style={cellStyle}
                              onMouseDown={(e) => {
                                if (
                                  editingCell?.r !== index ||
                                  editingCell?.c !== cIndex
                                ) {
                                  handleCellMouseDown(e, index, cIndex);
                                  endEditing();
                                  setTimeout(() => {
                                    const el = document.querySelector(
                                      `[data-row="${index}"][data-col="${cIndex}"]`,
                                    ) as HTMLElement;
                                    if (el) el.focus();
                                  }, 0);
                                }
                              }}
                              onDoubleClick={() => {
                                if (!isParent)
                                  beginEditing({ r: index, c: cIndex });
                              }}
                              onMouseEnter={(e) =>
                                handleCellMouseEnter(e, index, cIndex)
                              }
                            >
                              <div className="flex justify-end w-full h-full min-h-[30px]">
                                {!isParent ? (
                                  editingCell?.r === index &&
                                  editingCell?.c === cIndex ? (
                                    <DurationEditor
                                      task={task}
                                      field="remainingDuration"
                                      row={index}
                                      col={cIndex}
                                      hoursPerDay={workingHoursPerDay}
                                      initialText={durationInitialText}
                                      onCommit={handleUpdate}
                                      onFinish={() => endEditing()}
                                    />
                                  ) : (
                                    <div
                                      data-row={index}
                                      data-col={cIndex}
                                      tabIndex={0}
                                      className="w-full h-full min-h-[30px] bg-transparent outline-none focus:ring-1 focus:ring-inset focus:ring-blue-400 px-2 py-1 text-right font-mono text-sm text-slate-600 truncate"
                                    >
                                      {task.remainingDuration !== undefined
                                        ? task.remainingDuration
                                        : Math.max(
                                            0,
                                            task.duration -
                                              (task.actualDuration || 0),
                                          )}
                                    </div>
                                  )
                                ) : (
                                  <div
                                    data-row={index}
                                    data-col={cIndex}
                                    tabIndex={0}
                                    className="w-full outline-none focus:ring-1 focus:ring-inset focus:ring-blue-400 text-right px-2 py-1 font-mono text-sm text-slate-600 font-bold"
                                  >
                                    {task.remainingDuration !== undefined
                                      ? task.remainingDuration
                                      : Math.max(
                                          0,
                                          task.duration -
                                            (task.actualDuration || 0),
                                        )}
                                  </div>
                                )}
                              </div>
                            </td>
                          );
                        case "predecessors":
                          const predsStr =
                            task.predecessors
                              ?.map((pid) => wbsNumbers.get(pid))
                              .filter(Boolean)
                              .join(", ") || "";
                          return (
                            <td
                              key={col.id}
                              className={
                                cellClass + " text-center font-mono text-xs"
                              }
                              style={cellStyle}
                              onMouseDown={(e) => {
                                if (
                                  editingCell?.r !== index ||
                                  editingCell?.c !== cIndex
                                ) {
                                  handleCellMouseDown(e, index, cIndex);
                                  endEditing();
                                  setTimeout(() => {
                                    const el = document.querySelector(
                                      `[data-row="${index}"][data-col="${cIndex}"]`,
                                    ) as HTMLElement;
                                    if (el) el.focus();
                                  }, 0);
                                }
                              }}
                              onDoubleClick={() =>
                                beginEditing({ r: index, c: cIndex })
                              }
                              onMouseEnter={(e) =>
                                handleCellMouseEnter(e, index, cIndex)
                              }
                            >
                              {!isParent ? (
                                editingCell?.r === index &&
                                editingCell?.c === cIndex ? (
                                  <input
                                    type="text"
                                    data-row={index}
                                    data-col={cIndex}
                                    autoFocus
                                    className="bg-white ring-1 ring-blue-500 outline-none w-full h-full min-h-[30px] px-2 py-1 text-slate-800 text-[11px] font-mono text-left"
                                    defaultValue={predsStr}
                                    data-blur-editor
                                    onBlur={(e) => {
                                      endEditing();
                                      if (e.currentTarget.dataset.discardDraft === "true") return;
                                      const parts = e.target.value
                                        .split(",")
                                        .map((s) => s.trim())
                                        .filter(Boolean);
                                      const ids = parts
                                        .map((p) => taskIdByWbsNo.get(p))
                                        .filter(Boolean) as string[];
                                      handleUpdate(task.id, {
                                        predecessors: ids,
                                      });
                                    }}
                                  />
                                ) : (
                                  <div
                                    data-row={index}
                                    data-col={cIndex}
                                    tabIndex={0}
                                    className="w-full h-full min-h-[30px] bg-transparent outline-none focus:ring-1 focus:ring-inset focus:ring-blue-400 px-2 flex items-center justify-center text-slate-600 text-[11px] font-mono truncate cursor-pointer"
                                  >
                                    {predsStr}
                                  </div>
                                )
                              ) : (
                                <div
                                  data-row={index}
                                  data-col={cIndex}
                                  tabIndex={0}
                                  className="w-full h-full flex items-center justify-center outline-none focus:ring-1 focus:ring-inset focus:ring-blue-400"
                                >
                                  <span className="text-slate-400 block py-1">
                                    -
                                  </span>
                                </div>
                              )}
                            </td>
                          );
                        case "assignee":
                          return (
                            <td
                              key={col.id}
                              className={
                                cellClass + " text-center font-mono text-xs"
                              }
                              style={cellStyle}
                              onMouseDown={(e) => {
                                if (
                                  editingCell?.r !== index ||
                                  editingCell?.c !== cIndex
                                ) {
                                  handleCellMouseDown(e, index, cIndex);
                                  endEditing();
                                  setTimeout(() => {
                                    const el = document.querySelector(
                                      `[data-row="${index}"][data-col="${cIndex}"]`,
                                    ) as HTMLElement;
                                    if (el) el.focus();
                                  }, 0);
                                }
                              }}
                              onDoubleClick={() =>
                                beginEditing({ r: index, c: cIndex })
                              }
                              onMouseEnter={(e) =>
                                handleCellMouseEnter(e, index, cIndex)
                              }
                            >
                              {!isParent ? (
                                editingCell?.r === index &&
                                editingCell?.c === cIndex ? (
                                  <select
                                    data-row={index}
                                    data-col={cIndex}
                                    autoFocus
                                    className="appearance-none bg-white ring-1 ring-blue-500 outline-none w-full h-full min-h-[30px] px-2 py-1 text-slate-600 text-[11px] cursor-pointer"
                                    value={task.resourceId || ""}
                                    onChange={(e) =>
                                      handleUpdate(task.id, {
                                        resourceId: e.target.value || undefined,
                                      })
                                    }
                                    onBlur={() => endEditing()}
                                  >
                                    <option value="">未割当</option>
                                    {resources.map((res) => (
                                      <option key={res.id} value={res.id}>
                                        {res.name}
                                      </option>
                                    ))}
                                  </select>
                                ) : (
                                  <div
                                    data-row={index}
                                    data-col={cIndex}
                                    tabIndex={0}
                                    className="w-full h-full min-h-[30px] bg-transparent outline-none focus:ring-1 focus:ring-inset focus:ring-blue-400 px-2 py-1 text-slate-600 text-[11px] truncate flex items-center justify-center cursor-pointer"
                                  >
                                    {task.resourceId
                                      ? resources.find(
                                          (r) => r.id === task.resourceId,
                                        )?.name
                                      : "未割当"}
                                  </div>
                                )
                              ) : (
                                <div
                                  data-row={index}
                                  data-col={cIndex}
                                  tabIndex={0}
                                  className="w-full h-full flex items-center justify-center outline-none focus:ring-1 focus:ring-inset focus:ring-blue-400"
                                >
                                  <span className="text-slate-400 block py-1">
                                    -
                                  </span>
                                </div>
                              )}
                            </td>
                          );
                        case "startDate":
                          return (
                            <td
                              key={col.id}
                              className={
                                cellClass + " text-center font-mono text-xs"
                              }
                              style={cellStyle}
                              onMouseDown={(e) => {
                                if (
                                  editingCell?.r !== index ||
                                  editingCell?.c !== cIndex
                                ) {
                                  handleCellMouseDown(e, index, cIndex);
                                  endEditing();
                                  setTimeout(() => {
                                    const el = document.querySelector(
                                      `[data-row="${index}"][data-col="${cIndex}"]`,
                                    ) as HTMLElement;
                                    if (el) el.focus();
                                  }, 0);
                                }
                              }}
                              onDoubleClick={() =>
                                beginEditing({ r: index, c: cIndex })
                              }
                              onMouseEnter={(e) =>
                                handleCellMouseEnter(e, index, cIndex)
                              }
                            >
                              {editingCell?.r === index &&
                              editingCell?.c === cIndex ? (
                                <input
                                  type="date"
                                  data-row={index}
                                  data-col={cIndex}
                                  autoFocus
                                  onFocus={(e) => {
                                    if (e.target.showPicker) {
                                      try {
                                        e.target.showPicker();
                                      } catch (error) {
                                        // Ignore SecurityError from cross-origin iframe
                                      }
                                    }
                                  }}
                                  className="w-full h-full min-h-[30px] bg-white ring-1 ring-blue-500 outline-none px-2 py-1 min-w-[max-content] text-slate-600 text-center text-[11px]"
                                  value={formatDate(
                                    task.manualStartDate ||
                                      task.earlyStart ||
                                      task.startDate,
                                  )}
                                  onChange={(e) =>
                                    handleUpdate(task.id, {
                                      manualStartDate: parseDateString(
                                        e.target.value,
                                      ),
                                    })
                                  }
                                  onBlur={() => endEditing()}
                                />
                              ) : (
                                <div
                                  data-row={index}
                                  data-col={cIndex}
                                  tabIndex={0}
                                  className="w-full h-full min-h-[30px] bg-transparent outline-none focus:ring-1 focus:ring-inset focus:ring-blue-400 px-2 py-1 text-slate-600 text-center text-[11px] flex items-center justify-center truncate"
                                >
                                  {formatDate(
                                    task.manualStartDate ||
                                      task.earlyStart ||
                                      task.startDate,
                                  )}
                                </div>
                              )}
                            </td>
                          );
                        case "endDate":
                          return (
                            <td
                              key={col.id}
                              className={
                                cellClass + " text-center font-mono text-xs"
                              }
                              style={cellStyle}
                              onMouseDown={(e) => {
                                if (
                                  editingCell?.r !== index ||
                                  editingCell?.c !== cIndex
                                ) {
                                  handleCellMouseDown(e, index, cIndex);
                                  endEditing();
                                  setTimeout(() => {
                                    const el = document.querySelector(
                                      `[data-row="${index}"][data-col="${cIndex}"]`,
                                    ) as HTMLElement;
                                    if (el) el.focus();
                                  }, 0);
                                }
                              }}
                              onDoubleClick={() =>
                                beginEditing({ r: index, c: cIndex })
                              }
                              onMouseEnter={(e) =>
                                handleCellMouseEnter(e, index, cIndex)
                              }
                            >
                              {editingCell?.r === index &&
                              editingCell?.c === cIndex ? (
                                <input
                                  type="date"
                                  data-row={index}
                                  data-col={cIndex}
                                  autoFocus
                                  onFocus={(e) => {
                                    if (e.target.showPicker) {
                                      try {
                                        e.target.showPicker();
                                      } catch (error) {
                                        // Ignore SecurityError from cross-origin iframe
                                      }
                                    }
                                  }}
                                  className="w-full h-full min-h-[30px] bg-white ring-1 ring-blue-500 outline-none px-2 py-1 min-w-[max-content] text-slate-600 text-center text-[11px]"
                                  value={formatEndDate(
                                    task.manualEndDate ||
                                      task.earlyFinish ||
                                      task.endDate,
                                  )}
                                  onChange={(e) =>
                                    handleUpdate(task.id, {
                                      manualEndDate: parseEndDateString(
                                        e.target.value,
                                      ),
                                    })
                                  }
                                  onBlur={() => endEditing()}
                                />
                              ) : (
                                <div
                                  data-row={index}
                                  data-col={cIndex}
                                  tabIndex={0}
                                  className="w-full h-full min-h-[30px] bg-transparent outline-none focus:ring-1 focus:ring-inset focus:ring-blue-400 px-2 py-1 text-slate-600 text-center text-[11px] flex items-center justify-center truncate"
                                >
                                  {formatEndDate(
                                    task.manualEndDate ||
                                      task.earlyFinish ||
                                      task.endDate,
                                  )}
                                </div>
                              )}
                            </td>
                          );
                        case "progress":
                          return (
                            <td
                              key={col.id}
                              className={cellClass}
                              style={cellStyle}
                              onMouseDown={(e) => {
                                if (
                                  editingCell?.r !== index ||
                                  editingCell?.c !== cIndex
                                ) {
                                  handleCellMouseDown(e, index, cIndex);
                                  endEditing();
                                  setTimeout(() => {
                                    const el = document.querySelector(
                                      `[data-row="${index}"][data-col="${cIndex}"]`,
                                    ) as HTMLElement;
                                    if (el) el.focus();
                                  }, 0);
                                }
                              }}
                              onDoubleClick={() =>
                                beginEditing({ r: index, c: cIndex })
                              }
                              onMouseEnter={(e) =>
                                handleCellMouseEnter(e, index, cIndex)
                              }
                            >
                              {!isParent ? (
                                <div
                                  data-row={index}
                                  data-col={cIndex}
                                  tabIndex={0}
                                  className={`flex items-center gap-1.5 h-full min-h-[30px] w-full px-2 outline-none focus:ring-1 focus:ring-inset focus:ring-blue-400 ${editingCell?.r === index && editingCell?.c === cIndex ? "bg-white ring-1 ring-blue-500" : "bg-transparent"}`}
                                >
                                  <span className="font-mono font-medium text-slate-500 text-[9px] w-5 text-right shrink-0">
                                    {task.progress}%
                                  </span>
                                  <input
                                    type="range"
                                    min={0}
                                    max={100}
                                    step={5}
                                    className="w-full h-1.5 bg-slate-200 rounded-lg appearance-none cursor-pointer accent-blue-500"
                                    value={task.progress}
                                    onChange={(e) => {
                                      const p = Number(e.target.value);
                                      handleUpdate(task.id, {
                                        progress: p,
                                        status:
                                          p === 100
                                            ? "done"
                                            : p === 0
                                              ? "todo"
                                              : "in_progress",
                                      });
                                    }}
                                  />
                                </div>
                              ) : (
                                <div
                                  data-row={index}
                                  data-col={cIndex}
                                  tabIndex={0}
                                  className="flex items-center gap-1.5 pl-3 pr-2 h-full min-h-[30px] w-full outline-none focus:ring-1 focus:ring-inset focus:ring-blue-400"
                                >
                                  <span className="font-mono text-slate-400 text-[9px] w-5 text-right shrink-0">
                                    {task.progress}%
                                  </span>
                                  <div className="w-full bg-slate-100 h-1 rounded-full overflow-hidden">
                                    <div
                                      className="bg-slate-400 h-full"
                                      style={{ width: `${task.progress}%` }}
                                    ></div>
                                  </div>
                                </div>
                              )}
                            </td>
                          );
                        case "status":
                          return (
                            <td
                              key={col.id}
                              className={cellClass + " text-center"}
                              style={cellStyle}
                              onMouseDown={(e) => {
                                if (
                                  editingCell?.r !== index ||
                                  editingCell?.c !== cIndex
                                ) {
                                  handleCellMouseDown(e, index, cIndex);
                                  endEditing();
                                  setTimeout(() => {
                                    const el = document.querySelector(
                                      `[data-row="${index}"][data-col="${cIndex}"]`,
                                    ) as HTMLElement;
                                    if (el) el.focus();
                                  }, 0);
                                }
                              }}
                              onDoubleClick={() =>
                                beginEditing({ r: index, c: cIndex })
                              }
                              onMouseEnter={(e) =>
                                handleCellMouseEnter(e, index, cIndex)
                              }
                            >
                              {editingCell?.r === index &&
                              editingCell?.c === cIndex ? (
                                <select
                                  data-row={index}
                                  data-col={cIndex}
                                  autoFocus
                                  className={`text-[10px] font-semibold flex items-center justify-center bg-white ring-1 ring-blue-500 px-2 py-1 outline-none cursor-pointer appearance-none text-center h-full min-h-[30px] w-full ${TASK_STATUS_TEXT_CLASS[task.status]}`}
                                  value={task.status}
                                  onChange={(e) => {
                                    const st = e.target.value as TaskStatus;
                                    handleUpdate(task.id, {
                                      status: st,
                                      progress: resolveProgressForStatus(
                                        st,
                                        task.progress,
                                      ),
                                    });
                                  }}
                                  onBlur={() => endEditing()}
                                >
                                  <option value="todo">未着手</option>
                                  <option value="in_progress">進行中</option>
                                  <option value="on_hold">保留/待ち</option>
                                  <option value="done">完了</option>
                                </select>
                              ) : (
                                <div
                                  data-row={index}
                                  data-col={cIndex}
                                  tabIndex={0}
                                  className={`text-[10px] font-semibold flex items-center justify-center bg-transparent outline-none focus:ring-1 focus:ring-inset focus:ring-blue-400 h-full min-h-[30px] w-full truncate ${TASK_STATUS_TEXT_CLASS[task.status]}`}
                                >
                                  {TASK_STATUS_LABEL[task.status]}
                                </div>
                              )}
                            </td>
                          );
                        case "actions":
                          return (
                            <td
                              key={col.id}
                              className={cellClass + " p-0 text-center"}
                              style={cellStyle}
                              onMouseDown={(e) =>
                                handleCellMouseDown(e, index, cIndex)
                              }
                              onMouseEnter={(e) =>
                                handleCellMouseEnter(e, index, cIndex)
                              }
                            >
                              <div
                                data-row={index}
                                data-col={cIndex}
                                tabIndex={0}
                                className="flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity w-full h-full min-h-[30px] outline-none focus:ring-1 focus:ring-inset focus:ring-blue-400 focus:opacity-100"
                              >
                                <button
                                  onClick={() => handleOutdent(task)}
                                  disabled={!canOutdent}
                                  className={`p-1 rounded mx-0.5 ${canOutdent ? "text-slate-400 hover:text-blue-600 hover:bg-blue-50" : "text-slate-200 cursor-not-allowed"}`}
                                  title="レベルを上げる (親から外す) (Alt+Shift+←)"
                                >
                                  <Outdent className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  onClick={() => handleIndent(task)}
                                  disabled={!canIndent}
                                  className={`p-1 rounded mx-0.5 ${canIndent ? "text-slate-400 hover:text-blue-600 hover:bg-blue-50" : "text-slate-200 cursor-not-allowed"}`}
                                  title="レベルを下げる (上のタスクの子にする) (Alt+Shift+→)"
                                >
                                  <Indent className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  onClick={() => {
                                    addTask({
                                      name: "新しいタスク",
                                      duration: 8,
                                      type: "regular",
                                      parentId: task.id,
                                    });
                                    updateTask(task.id, { isExpanded: true });
                                  }}
                                  className="p-1 text-slate-400 hover:text-emerald-600 hover:bg-emerald-50 rounded mx-0.5"
                                  title="サブタスクを追加"
                                >
                                  <ListPlus className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  onClick={() => deleteTask(task.id)}
                                  className="p-1 text-slate-400 hover:text-red-500 hover:bg-red-50 rounded mx-0.5"
                                  title="削除 (Ctrl+- / ⌘+-)"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </td>
                          );
                        default:
                          return null;
                      }
                    })}
                  <td className="p-0 border-b border-slate-100" />
                </tr>
              );
            })}
            {visibleTasks.length === 0 && (
              <tr>
                <td
                  colSpan={columns.filter((c) => c.visible).length + 1}
                  className="p-8 text-center text-slate-400"
                >
                  タスクが登録されていません
                </td>
              </tr>
            )}

            {/* New Task Row */}
            <tr className="border-b border-slate-100 hover:bg-slate-50 transition-colors">
              <td className="p-0 border-r border-slate-100 bg-slate-50 sticky left-0 z-[55] shadow-[1px_0_0_0_#f1f5f9]" />
              {columns
                .filter((c) => c.visible)
                .map((col, cIndex) => {
                  const stickyInfo = stickyColumns.get(col.id);
                  const isSticky = stickyInfo?.isSticky;
                  const stickyClass = isSticky
                    ? "sticky z-40 bg-slate-50 shadow-[1px_0_0_0_#f1f5f9]"
                    : "relative";
                  const cellStyle = { left: isSticky ? stickyInfo.left : undefined };
                  if (col.id === "name") {
                    return (
                      <td
                        key={col.id}
                        className={`p-0 border-r border-slate-100 ${stickyClass}`}
                        style={cellStyle}
                      >
                        <div className="flex items-center w-full h-full min-h-[30px] pl-8">
                          <input
                            type="text"
                            data-row={visibleTasks.length}
                            data-col={cIndex}
                            placeholder="+ タスクを追加..."
                            className="bg-transparent outline-none px-1.5 py-1 min-h-[30px] w-full flex-1 font-medium text-slate-400 placeholder:text-slate-400 focus:text-slate-700 text-sm"
                            onFocus={() => {
                              setSelectionStart(null);
                              setSelectionEnd(null);
                            }}
                            onKeyDown={(e) => {
                              if (e.nativeEvent.isComposing) return;
                              if (e.key === "Escape") {
                                e.preventDefault();
                                e.currentTarget.dataset.discardDraft = "true";
                                e.currentTarget.blur();
                              } else if (e.key === "Enter") {
                                const val = e.currentTarget.value;
                                if (val.trim()) {
                                  addTask({
                                    name: val.trim(),
                                    duration: 8,
                                    type: "regular",
                                  });
                                  e.currentTarget.value = "";
                                }
                              }
                            }}
                            onBlur={(e) => {
                              if (e.currentTarget.dataset.discardDraft === "true") {
                                delete e.currentTarget.dataset.discardDraft;
                                e.currentTarget.value = "";
                                return;
                              }
                              const val = e.currentTarget.value;
                              if (val.trim()) {
                                addTask({
                                  name: val.trim(),
                                  duration: 8,
                                  type: "regular",
                                });
                                e.currentTarget.value = "";
                              }
                            }}
                          />
                        </div>
                      </td>
                    );
                  }
                  return (
                    <td
                      key={col.id}
                      className={`p-0 border-r border-slate-100 ${stickyClass}`}
                      style={cellStyle}
                      data-row={visibleTasks.length}
                      data-col={cIndex}
                      tabIndex={0}
                      onMouseDown={(e) =>
                        handleCellMouseDown(e, visibleTasks.length, cIndex)
                      }
                    />
                  );
                })}
              <td className="p-0" />
            </tr>
          </tbody>
          <tfoot className="bg-slate-100 font-bold text-slate-700 sticky bottom-0 z-[60] shadow-[0_-1px_3px_rgba(0,0,0,0.05)] border-t border-slate-300">
            <tr>
              <td className="p-0 border-r border-slate-200 bg-slate-100 sticky left-0 z-[70] shadow-[1px_0_0_0_#e2e8f0]" />
              {columns
                .filter((c) => c.visible)
                .map((col, idx) => {
                  const stickyInfo = stickyColumns.get(col.id);
                  const stickyClass = stickyInfo?.isSticky ? "sticky z-[60] bg-slate-100 shadow-[1px_0_0_0_#cbd5e1]" : "relative";
                  const cellStyle = { left: stickyInfo?.isSticky ? stickyInfo.left : undefined };
                  switch (col.id) {
                    case "name":
                      return (
                        <td
                          key={col.id}
                          className={`p-2 px-3 border-r border-slate-200 text-right text-xs ${stickyClass}`}
                          style={cellStyle}
                        >
                          プロジェクト全体合算
                        </td>
                      );
                    case "duration":
                      return (
                        <td
                          key={col.id}
                          className={`p-2 border-r border-slate-200 text-right font-mono text-sm ${stickyClass}`}
                          style={cellStyle}
                        >
                          {Math.round(totalDuration * 10) / 10}
                        </td>
                      );
                    case "actualDuration":
                      return (
                        <td
                          key={col.id}
                          className={`p-2 border-r border-slate-200 text-right font-mono text-sm ${stickyClass}`}
                          style={cellStyle}
                        >
                          {Math.round(totalActual * 10) / 10}
                        </td>
                      );
                    case "remainingDuration":
                      return (
                        <td
                          key={col.id}
                          className={`p-2 border-r border-slate-200 text-right font-mono text-sm ${stickyClass}`}
                          style={cellStyle}
                        >
                          {Math.round(totalRemaining * 10) / 10}
                        </td>
                      );
                    case "assignee":
                      return (
                        <td
                          key={col.id}
                          className={`p-2 border-r border-slate-200 text-center text-[10px] text-slate-500 font-normal ${stickyClass}`}
                          style={cellStyle}
                        >
                          総作業見込み: {Math.round(totalExpected * 10) / 10}h
                        </td>
                      );
                    case "progress":
                      return (
                        <td
                          key={col.id}
                          className={`p-2 border-r border-slate-200 ${stickyClass}`}
                          style={cellStyle}
                        >
                          <div className="flex items-center gap-2 pl-1">
                            <span className="font-mono text-slate-600 text-[10px] w-5 text-right shrink-0">
                              {overallProgress}%
                            </span>
                            <div className="w-full bg-slate-200 h-1.5 rounded-full overflow-hidden">
                              <div
                                className="bg-blue-600 h-full"
                                style={{ width: `${overallProgress}%` }}
                              ></div>
                            </div>
                          </div>
                        </td>
                      );
                    case "status":
                      return (
                        <td
                          key={col.id}
                          className={`p-2 text-center text-xs border-r border-slate-200 ${stickyClass}`}
                          style={cellStyle}
                        >
                          {overallProgress === 100 ? "完了" : "進行中"}
                        </td>
                      );
                    case "startDate":
                    case "endDate":
                    case "actions":
                      return (
                        <td
                          key={col.id}
                          className={`p-2 border-r border-slate-200 ${stickyClass}`}
                          style={cellStyle}
                        ></td>
                      );
                    default:
                      return (
                        <td
                          key={col.id}
                          className={`p-2 border-r border-slate-200 ${stickyClass}`}
                          style={cellStyle}
                        ></td>
                      );
                  }
                })}
              <td className="p-2 border-slate-200" />
            </tr>
          </tfoot>
        </table>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

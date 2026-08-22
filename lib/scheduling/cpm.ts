import type { Task } from "../types.ts";
import { getTaskPredecessorIds } from "../types.ts";
import {
  addWorkingHoursMs,
  snapToWorkingDay,
  subWorkingHoursMs,
} from "./calendar.ts";
import { extractCriticalChain } from "./criticalChain.ts";
import type { ScheduleInput } from "./types.ts";

export const calculateSchedule = (input: ScheduleInput): Task[] => {
  // Create fresh references for all tasks so React detects the update
  const tasks = input.tasks.map((t) => ({ ...t }));
  const parentTaskIds = new Set(
    tasks.map((t) => t.parentId).filter(Boolean),
  );

  // Topological sort (naive) - only for leaf tasks or tasks without children
  const sorted: Task[] = [];
  const visited = new Set<string>();
  const visiting = new Set<string>();

  const visit = (taskId: string) => {
    if (visited.has(taskId)) return;
    if (visiting.has(taskId)) return; // Cycle detected: ignore the edge
    const task = tasks.find((t) => t.id === taskId);
    if (!task || parentTaskIds.has(taskId)) return; // Skip parents in CPM graph

    visiting.add(taskId);
    getTaskPredecessorIds(task).forEach(visit);
    visiting.delete(taskId);

    visited.add(taskId);
    sorted.push(task);
  };

  tasks.forEach((t) => {
    if (!parentTaskIds.has(t.id)) visit(t.id);
  });

  // Forward pass (Early Start/Finish)
  sorted.forEach((task) => {
    let baseStart = task.manualStartDate
      ? task.manualStartDate.getTime()
      : input.projectStartDate.getTime();
    let maxEarlyFinish = snapToWorkingDay(baseStart);
    let maxBaselineEarlyFinish = snapToWorkingDay(baseStart);

    getTaskPredecessorIds(task).forEach((pid) => {
      const pred = tasks.find((t) => t.id === pid);
      if (pred && pred.earlyFinish) {
        const predFinish = snapToWorkingDay(pred.earlyFinish.getTime());
        if (predFinish > maxEarlyFinish) {
          maxEarlyFinish = predFinish;
        }
      }
      if (pred && (pred as any).baselineEarlyFinish) {
        const predBaseFinish = snapToWorkingDay(
          (pred as any).baselineEarlyFinish.getTime(),
        );
        if (predBaseFinish > maxBaselineEarlyFinish) {
          maxBaselineEarlyFinish = predBaseFinish;
        }
      }
    });

    const safeProgress = task.progress || 0;
    const actual =
      task.actualDuration !== undefined
        ? task.actualDuration
        : task.duration * (safeProgress / 100);
    const remaining =
      task.remainingDuration !== undefined
        ? task.remainingDuration
        : Math.max(0, task.duration - actual);

    if (task.type === "feeding_buffer") {
      if (task.originalBufferDuration === undefined) {
        task.originalBufferDuration = Math.max(1, task.duration);
        (task as any).baselineEndOfFeedingBuffer = addWorkingHoursMs(
          maxBaselineEarlyFinish,
          task.originalBufferDuration,
        );
      }
      const origDur = task.originalBufferDuration;
      const baselineEndMs =
        (task as any).baselineEndOfFeedingBuffer ||
        addWorkingHoursMs(maxBaselineEarlyFinish, origDur);

      task.earlyStart = new Date(maxEarlyFinish);

      // 合流バッファの役割は、後続タスクの開始日（＝ベースラインの終了期日）を守ること
      // 先行が遅れて maxEarlyFinish が baselineEndMs に近づけば、duration は減る
      const bufferRemainingMs = baselineEndMs - maxEarlyFinish;

      if (bufferRemainingMs > 0) {
        task.duration = Math.max(
          0,
          (bufferRemainingMs / (24 * 60 * 60 * 1000)) *
            (input.workingHoursPerDay || 6),
        );
        task.earlyFinish = new Date(baselineEndMs);
      } else {
        // バッファを食いつぶした（消費し切った）場合、期間は0になり後ろに押し出される
        task.duration = 0;
        task.earlyFinish = new Date(maxEarlyFinish);
      }

      (task as any).baselineEarlyStart = new Date(maxBaselineEarlyFinish);
      (task as any).baselineEarlyFinish = new Date(baselineEndMs);
    } else {
      const expectedDuration = actual + remaining;

      const resourceInfo = input.resources.find(
        (r) => r.id === task.resourceId,
      );
      const resProductivity = resourceInfo?.productivity || 1.0;
      const resCapacity = resourceInfo?.capacity;

      const requiredEffort = expectedDuration / resProductivity;
      const requiredBaselineEffort = task.duration / resProductivity;

      task.earlyStart = new Date(maxEarlyFinish);
      task.earlyFinish = new Date(
        addWorkingHoursMs(maxEarlyFinish, requiredEffort, resCapacity),
      );

      (task as any).baselineEarlyStart = new Date(maxBaselineEarlyFinish);
      (task as any).baselineEarlyFinish = new Date(
        addWorkingHoursMs(
          maxBaselineEarlyFinish,
          requiredBaselineEffort,
          resCapacity,
        ),
      );
    }

    // Default start/end to early dates
    task.startDate = new Date(task.earlyStart);
    task.endDate = new Date(task.earlyFinish);
  });

  // Update dynamic buffers inline based on store config
  const config = input.bufferConfig;
  let dynamicProjectBufferHours = 0;

  const leafTasks = tasks.filter(
    (t) => !tasks.some((p) => p.parentId === t.id),
  );
  const criticalTasks = leafTasks.filter(
    (t) => t.isCritical && t.type === "regular",
  );

  if (config.type === "ratio") {
    const totalPooledDuration = criticalTasks.reduce(
      (acc, t) => acc + ((t.originalEstimate || t.duration) - t.duration),
      0,
    );
    if (totalPooledDuration > 0) {
      // CCPM: 削られた安全余裕（プール）の合計の ratio % をプロジェクトバッファとする
      dynamicProjectBufferHours =
        totalPooledDuration * (config.ratio / 100);
    } else {
      const totalCriticalDuration = criticalTasks.reduce(
        (acc, t) => acc + t.duration,
        0,
      );
      dynamicProjectBufferHours =
        totalCriticalDuration * (config.ratio / 100);
    }
  } else if (config.type === "hours") {
    dynamicProjectBufferHours = config.hours;
  } else if (config.type === "endDate" && config.endDate) {
    let maxEarlyFinish = snapToWorkingDay(input.projectStartDate.getTime());
    const validPrecedingTasks = leafTasks.filter(
      (t) => t.type !== "project_buffer",
    );
    validPrecedingTasks.forEach((t) => {
      if ((t as any).baselineEarlyFinish) {
        const finish = snapToWorkingDay(
          (t as any).baselineEarlyFinish.getTime(),
        );
        if (finish > maxEarlyFinish) {
          maxEarlyFinish = finish;
        }
      }
    });
    const endMs = config.endDate.getTime();
    const adjustedEndMs = endMs + 24 * 60 * 60 * 1000;
    if (adjustedEndMs > maxEarlyFinish) {
      const daysDiff =
        (adjustedEndMs - maxEarlyFinish) / (24 * 60 * 60 * 1000);
      dynamicProjectBufferHours = Math.max(
        0,
        daysDiff * (input.workingHoursPerDay || 6),
      ); // Remove round so it's exact
    }
  }

  let totalDelay = 0;
  leafTasks.forEach((t) => {
    if (t.type !== "project_buffer" && t.type !== "feeding_buffer") {
      const safeProgress = t.progress || 0;
      const actual =
        t.actualDuration !== undefined
          ? t.actualDuration
          : t.duration * (safeProgress / 100);
      const remaining =
        t.remainingDuration !== undefined
          ? t.remainingDuration
          : Math.max(0, t.duration - actual);
      const expectedTotal = actual + remaining;
      const taskDelay = expectedTotal - t.duration;
      totalDelay += taskDelay;
    }
  });

  tasks.forEach((task) => {
    if (task.type === "project_buffer") {
      // Find max actual early finish to know where buffer STARTS
      let maxActualEarlyFinish = input.projectStartDate.getTime();
      let maxActualBaselineEarlyFinish = input.projectStartDate.getTime();

      leafTasks.forEach((t) => {
        if (t.type !== "project_buffer") {
          if (
            t.earlyFinish &&
            t.earlyFinish.getTime() > maxActualEarlyFinish
          ) {
            maxActualEarlyFinish = t.earlyFinish.getTime();
          }
          if (
            (t as any).baselineEarlyFinish &&
            (t as any).baselineEarlyFinish.getTime() >
              maxActualBaselineEarlyFinish
          ) {
            maxActualBaselineEarlyFinish = (
              t as any
            ).baselineEarlyFinish.getTime();
          }
        }
      });

      task.originalBufferDuration = dynamicProjectBufferHours; // new field to keep track
      (task as any).baselineEarlyStart = new Date(
        maxActualBaselineEarlyFinish,
      );

      if (config.type === "endDate" && config.endDate) {
        // In endDate mode, buffer ALWAYS finishes exactly at the config.endDate
        task.earlyStart = new Date(maxActualEarlyFinish);
        const endMs = config.endDate.getTime();
        const adjustedEndMs = endMs + 24 * 60 * 60 * 1000;
        task.earlyFinish = new Date(
          Math.max(task.earlyStart.getTime(), adjustedEndMs),
        );
        const actualDiff = adjustedEndMs - maxActualEarlyFinish;
        task.duration = Math.max(
          0,
          (actualDiff / (24 * 60 * 60 * 1000)) *
            (input.workingHoursPerDay || 6), // Use dynamic adjustedEndMs here correctly
        );
      } else {
        task.duration = Math.max(0, dynamicProjectBufferHours - totalDelay);
        // In ratio/hours mode, the literal target end date shifts based on original baseline
        task.earlyStart = new Date(maxActualEarlyFinish);
        task.earlyFinish = new Date(
          addWorkingHoursMs(task.earlyStart.getTime(), task.duration),
        );
      }
      task.endDate = new Date(task.earlyFinish);
    }
  });

  const hasDrivingPredecessor = leafTasks.some(
    (task) => task.drivingPredecessorId != null,
  );
  const criticalChainTaskIds = hasDrivingPredecessor
    ? new Set(
        extractCriticalChain(
          leafTasks
            .filter((task) => task.type === "regular")
            .map((task) => ({
              id: task.id,
              drivingPredecessorId: task.drivingPredecessorId,
              finishTime: task.earlyFinish!.getTime(),
              duration: task.duration,
            })),
        ),
      )
    : null;

  // Backward pass (Late Start/Finish & Slack)
  let projectEndWithoutBuffer = input.projectStartDate.getTime();
  sorted.forEach((t) => {
    if (
      t.type !== "project_buffer" &&
      t.earlyFinish &&
      t.earlyFinish.getTime() > projectEndWithoutBuffer
    ) {
      projectEndWithoutBuffer = t.earlyFinish.getTime();
    }
  });

  [...sorted].reverse().forEach((task) => {
    let minLateStart =
      task.type === "project_buffer"
        ? task.earlyFinish!.getTime()
        : projectEndWithoutBuffer;
    // find successors
    const successors = tasks.filter((t) =>
      getTaskPredecessorIds(t).includes(task.id),
    );
    successors.forEach((succ) => {
      if (succ.lateStart && succ.lateStart.getTime() < minLateStart) {
        minLateStart = succ.lateStart.getTime();
      }
    });

    task.lateFinish = new Date(minLateStart);

    if (task.type === "project_buffer" || task.type === "feeding_buffer") {
      task.lateStart = new Date(
        subWorkingHoursMs(minLateStart, task.duration),
      );
    } else {
      const resourceInfo = input.resources.find(
        (r) => r.id === task.resourceId,
      );
      const resProductivity = resourceInfo?.productivity || 1.0;
      const resCapacity = resourceInfo?.capacity;
      const safeProgress = task.progress || 0;
      const actual =
        task.actualDuration !== undefined
          ? task.actualDuration
          : task.duration * (safeProgress / 100);
      const remaining =
        task.remainingDuration !== undefined
          ? task.remainingDuration
          : Math.max(0, task.duration - actual);
      const expectedDuration = actual + remaining;
      const requiredEffort = expectedDuration / resProductivity;
      task.lateStart = new Date(
        subWorkingHoursMs(minLateStart, requiredEffort, resCapacity),
      );
    }

    task.slack =
      (task.lateFinish.getTime() - task.earlyFinish!.getTime()) /
      (24 * 60 * 60 * 1000);
    task.isCritical = criticalChainTaskIds
      ? criticalChainTaskIds.has(task.id)
      : task.slack <= 0;
  });

  // Calculate Parent Tasks bounds
  const calculateParentBounds = (parentId: string) => {
    const children = tasks.filter((t) => t.parentId === parentId);
    if (children.length === 0) return;

    let minStart = Number.MAX_SAFE_INTEGER;
    let maxEnd = 0;
    let maxLateEnd = 0;
    let minSlack = Number.MAX_SAFE_INTEGER;

    let totalDuration = 0;
    let totalActualDuration = 0;
    let totalRemainingDuration = 0;

    children.forEach((c) => {
      // Recursively calculate if child is also a parent
      if (parentTaskIds.has(c.id)) calculateParentBounds(c.id);

      if (c.earlyStart && c.earlyStart.getTime() < minStart)
        minStart = c.earlyStart.getTime();
      if (c.earlyFinish && c.earlyFinish.getTime() > maxEnd)
        maxEnd = c.earlyFinish.getTime();
      if (c.lateFinish && c.lateFinish.getTime() > maxLateEnd)
        maxLateEnd = c.lateFinish.getTime();
      if (c.slack !== undefined && c.slack < minSlack) minSlack = c.slack;

      totalDuration += c.duration;
      totalActualDuration +=
        c.actualDuration !== undefined
          ? c.actualDuration
          : c.duration * ((c.progress || 0) / 100);
      totalRemainingDuration +=
        c.remainingDuration !== undefined
          ? c.remainingDuration
          : Math.max(
              0,
              c.duration -
                (c.actualDuration !== undefined
                  ? c.actualDuration
                  : c.duration * ((c.progress || 0) / 100)),
            );
    });

    const parent = tasks.find((t) => t.id === parentId);
    if (parent && minStart !== Number.MAX_SAFE_INTEGER && maxEnd !== 0) {
      parent.earlyStart = new Date(minStart);
      parent.earlyFinish = new Date(maxEnd);
      parent.startDate = new Date(minStart);
      parent.endDate = new Date(maxEnd);

      parent.duration = totalDuration;
      parent.actualDuration = totalActualDuration;
      parent.remainingDuration = totalRemainingDuration;

      parent.isCritical = criticalChainTaskIds
        ? children.some((child) => child.isCritical)
        : minSlack <= 0;
      parent.slack = minSlack !== Number.MAX_SAFE_INTEGER ? minSlack : 0;

      const expectedWork = totalActualDuration + totalRemainingDuration;
      parent.progress =
        expectedWork > 0
          ? Math.round((totalActualDuration / expectedWork) * 100)
          : 0;
    }
  };

  // Find top-level parents and iterate
  const rootParents = Array.from(parentTaskIds).filter((pid) => {
    if (!pid) return false;
    const t = tasks.find((x) => x.id === pid);
    return t && !t.parentId;
  });
  rootParents.forEach((pid) => calculateParentBounds(pid as string));

  // Calculate feeding buffers for non-critical edges (Plan 2)
  const feedRatio = input.bufferConfig.feedingBufferRatio / 100;
  tasks.forEach((task) => {
    if (
      !task.isCritical &&
      task.type === "regular" &&
      !parentTaskIds.has(task.id)
    ) {
      const successors = tasks.filter((t) =>
        getTaskPredecessorIds(t).includes(task.id),
      );
      const hasCriticalSuccessor = successors.some((t) => t.isCritical);

      if (hasCriticalSuccessor) {
        // Calculate chain length
        const visited = new Set<string>();
        const walkBack = (tId: string): number => {
          if (visited.has(tId)) return 0;
          visited.add(tId);
          const node = tasks.find((x) => x.id === tId);
          if (!node || node.isCritical) return 0;
          let maxP = 0;
          getTaskPredecessorIds(node).forEach((pid) => {
            maxP = Math.max(maxP, walkBack(pid));
          });
          return maxP + node.duration;
        };
        const chainLen = walkBack(task.id);
        // Limit buffer to slack hours
        task.calculatedFeedingBuffer = Math.min(
          chainLen * feedRatio,
          (task.slack || 0) * (input.workingHoursPerDay || 6),
        );
      } else {
        task.calculatedFeedingBuffer = 0;
      }
    } else {
      task.calculatedFeedingBuffer = 0;
    }
  });

  return tasks;
};

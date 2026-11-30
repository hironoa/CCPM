import { assertAcyclicDependencies, assertAcyclicLeafDependencies, resolveLeafPredecessors } from "./dependencies.ts";
import type { Task } from "../types.ts";
import {
  addWorkingHoursMs,
  getWorkingHoursDiff,
  snapToWorkingDay,
  subWorkingHoursMs,
} from "./calendar.ts";
import { calculateProjectBufferHours, getFeedingChainDuration, getProjectBufferStatus } from "./buffers.ts";
import { extractCriticalChain } from "./criticalChain.ts";
import type { ScheduleInput } from "./types.ts";

export const calculateSchedule = (input: ScheduleInput): Task[] => {
  assertAcyclicDependencies(input.tasks);
  // 親タスク経由の読み替えで初めて循環する指定も、順序を決められないので計算しない。
  assertAcyclicLeafDependencies(input.tasks);
  // Create fresh references for all tasks so React detects the update
  const tasks = input.tasks.map((t) => ({ ...t }));
  const parentTaskIds = new Set(
    tasks.map((t) => t.parentId).filter(Boolean),
  );

  // 親タスクが絡む先行は、子を持たないタスクどうしの関係に直してから計算する。
  const leafPredecessors = resolveLeafPredecessors(tasks);
  const getTaskPredecessorIds = (task: Task): string[] => [
    ...(leafPredecessors.get(task.id) ?? []),
    ...(task.resourcePredecessors ?? []),
  ];
  // 前回の計算結果を先行の完了日として読まないよう、今回計算する値は先に消しておく。
  tasks.forEach((task) => {
    if (parentTaskIds.has(task.id) || task.type === "project_buffer") return;
    task.earlyFinish = undefined;
    task.baselineEarlyFinish = undefined;
  });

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

  // 資源均し済みかどうかだけ引き継ぎ、古い駆動先行ID自体は信用しない。
  const chainMode = input.tasks.some(t => t.drivingPredecessorId !== undefined);
  const drivers = new Map<string, string | null>();

  // Forward pass (Early Start/Finish)
  sorted.forEach((task) => {
    if (task.type === "project_buffer") return;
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
      if (pred && pred.baselineEarlyFinish) {
        const predBaseFinish = snapToWorkingDay(
          pred.baselineEarlyFinish.getTime(),
        );
        if (predBaseFinish > maxBaselineEarlyFinish) {
          maxBaselineEarlyFinish = predBaseFinish;
        }
      }
    });

    // 現在の開始日を決めた先行だけを選ぶ。手動開始がそれより遅ければ経路を切る。
    const drivingCandidates = getTaskPredecessorIds(task)
      .map(id => tasks.find(t => t.id === id))
      .filter((pred): pred is Task => !!pred?.earlyFinish &&
        snapToWorkingDay(pred.earlyFinish.getTime()) === maxEarlyFinish);
    drivingCandidates.sort((a, b) =>
      b.earlyFinish!.getTime() - a.earlyFinish!.getTime() ||
      Number(task.resourcePredecessors?.includes(b.id) ?? false) - Number(task.resourcePredecessors?.includes(a.id) ?? false) ||
      a.id.localeCompare(b.id));
    const driver = drivingCandidates[0]?.id ?? null;
    drivers.set(task.id, driver);
    if (chainMode) task.drivingPredecessorId = driver;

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
        task.baselineEndOfFeedingBuffer = new Date(
          addWorkingHoursMs(
            maxBaselineEarlyFinish,
            task.originalBufferDuration, input.workingHoursPerDay,
          ),
        );
      }
      const origDur = task.originalBufferDuration;
      const baselineEndMs = Number(
        task.baselineEndOfFeedingBuffer ||
          addWorkingHoursMs(maxBaselineEarlyFinish, origDur, input.workingHoursPerDay),
      );

      task.earlyStart = new Date(maxEarlyFinish);

      // 合流バッファの役割は、後続タスクの開始日（＝ベースラインの終了期日）を守ること
      // 先行が遅れて maxEarlyFinish が baselineEndMs に近づけば、duration は減る
      const bufferRemainingMs = baselineEndMs - maxEarlyFinish;

      if (bufferRemainingMs > 0) {
        task.duration = Math.max(
          0,
          getWorkingHoursDiff(maxEarlyFinish, baselineEndMs, input.workingHoursPerDay),
        );
        task.earlyFinish = new Date(baselineEndMs);
      } else {
        // バッファを食いつぶした（消費し切った）場合、期間は0になり後ろに押し出される
        task.duration = 0;
        task.earlyFinish = new Date(maxEarlyFinish);
      }

      task.baselineEarlyStart = new Date(maxBaselineEarlyFinish);
      task.baselineEarlyFinish = new Date(baselineEndMs);
    } else {
      const expectedDuration = actual + remaining;

      const resourceInfo = input.resources.find(
        (r) => r.id === task.resourceId,
      );
      const resProductivity = resourceInfo?.productivity || 1.0;
      const resCapacity = resourceInfo?.capacity || input.workingHoursPerDay;

      const requiredEffort = expectedDuration / resProductivity;
      const requiredBaselineEffort = task.duration / resProductivity;

      // 入力した終了日は「この日まで掛かる」予定として扱い、見積もりより先ならそこまで延ばす。
      // 見積もりが収まらない（入力した終了日のほうが早い）場合は、見積もりどおりの終了を保つ。
      const manualEndMs = task.manualEndDate?.getTime();
      const untilManualEnd = (finishMs: number) =>
        manualEndMs !== undefined && !isNaN(manualEndMs) && manualEndMs > finishMs
          ? manualEndMs
          : finishMs;

      task.earlyStart = new Date(maxEarlyFinish);
      task.earlyFinish = new Date(
        untilManualEnd(addWorkingHoursMs(maxEarlyFinish, requiredEffort, resCapacity)),
      );

      task.baselineEarlyStart = new Date(maxBaselineEarlyFinish);
      task.baselineEarlyFinish = new Date(
        untilManualEnd(
          addWorkingHoursMs(
            maxBaselineEarlyFinish,
            requiredBaselineEffort,
            resCapacity,
          ),
        ),
      );
    }

    // Default start/end to early dates
    task.startDate = new Date(task.earlyStart);
    task.endDate = new Date(task.earlyFinish);
  });

  const leafTasks = tasks.filter(t => !parentTaskIds.has(t.id));
  const regularDriver = (task: Task): string | null => {
    let id = drivers.get(task.id) ?? null;
    const seen = new Set<string>();
    while (id && !seen.has(id)) {
      seen.add(id);
      const pred = tasks.find(t => t.id === id);
      if (pred?.type === "regular") return id;
      id = drivers.get(id) ?? null;
    }
    return null;
  };
  const criticalChainTaskIds = chainMode ? new Set(extractCriticalChain(
    leafTasks.filter(t => t.type === "regular").map(task => ({
      id: task.id, drivingPredecessorId: regularDriver(task),
      finishTime: task.earlyFinish!.getTime(), duration: task.duration,
    })),
  )) : null;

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
    if (task.type === "project_buffer") return;
    let minLateStart = projectEndWithoutBuffer;
    // find successors
    const successors = tasks.filter((t) =>
      t.type !== "project_buffer" && getTaskPredecessorIds(t).includes(task.id),
    );
    successors.forEach((succ) => {
      if (succ.lateStart && succ.lateStart.getTime() < minLateStart) {
        minLateStart = succ.lateStart.getTime();
      }
    });

    task.lateFinish = new Date(minLateStart);

    if (task.type === "feeding_buffer") {
      task.lateStart = new Date(
        subWorkingHoursMs(minLateStart, task.duration, input.workingHoursPerDay),
      );
    } else {
      const resourceInfo = input.resources.find(
        (r) => r.id === task.resourceId,
      );
      const resProductivity = resourceInfo?.productivity || 1.0;
      const resCapacity = resourceInfo?.capacity || input.workingHoursPerDay;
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
      getWorkingHoursDiff(task.earlyFinish!.getTime(), task.lateFinish.getTime(), input.workingHoursPerDay) /
      input.workingHoursPerDay;
    task.isCritical = criticalChainTaskIds
      ? criticalChainTaskIds.has(task.id)
      : task.slack <= 0;
  });

  // 今回のクリティカル判定を確定した後にPBを算定する。
  const config = input.bufferConfig;
  const dynamicProjectBufferHours = calculateProjectBufferHours(
    tasks, config, input.workingHoursPerDay, input.projectStartDate,
  );
  const bufferStatus = getProjectBufferStatus(tasks, dynamicProjectBufferHours, input.workingHoursPerDay, input.projectStartDate);
  tasks.forEach((task) => {
    if (task.type === "project_buffer") {
      const maxActualEarlyFinish = bufferStatus.forecastFinish;
      const maxActualBaselineEarlyFinish = bufferStatus.baselineFinish;

      task.originalBufferDuration = dynamicProjectBufferHours; // new field to keep track
      task.baselineEarlyStart = new Date(
        maxActualBaselineEarlyFinish,
      );

      if (config.type === "endDate" && config.endDate) {
        // In endDate mode, buffer ALWAYS finishes exactly at the config.endDate
        task.earlyStart = new Date(maxActualEarlyFinish);
        const adjustedEndMs = new Date(config.endDate.getFullYear(), config.endDate.getMonth(), config.endDate.getDate() + 1).getTime();
        task.earlyFinish = new Date(
          Math.max(task.earlyStart.getTime(), adjustedEndMs),
        );
        task.duration = Math.max(
          0,
          getWorkingHoursDiff(maxActualEarlyFinish, adjustedEndMs, input.workingHoursPerDay),
        );
      } else {
        task.duration = Math.max(0, bufferStatus.remainingBuffer);
        // In ratio/hours mode, the literal target end date shifts based on original baseline
        task.earlyStart = new Date(maxActualEarlyFinish);
        task.earlyFinish = new Date(
          addWorkingHoursMs(task.earlyStart.getTime(), task.duration, input.workingHoursPerDay),
        );
      }
      task.startDate = new Date(task.earlyStart);
      task.endDate = new Date(task.earlyFinish);
      task.baselineEarlyFinish = config.type === "endDate" && config.endDate
        ? new Date(config.endDate.getFullYear(), config.endDate.getMonth(), config.endDate.getDate() + 1)
        : new Date(addWorkingHoursMs(maxActualBaselineEarlyFinish, dynamicProjectBufferHours, input.workingHoursPerDay));
      task.lateFinish = new Date(task.earlyFinish);
      task.lateStart = new Date(subWorkingHoursMs(task.earlyFinish.getTime(), task.duration, input.workingHoursPerDay));
      task.slack = 0;
      task.isCritical = !chainMode;
    }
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
        t.type !== "project_buffer" && getTaskPredecessorIds(t).includes(task.id),
      );
      const hasCriticalSuccessor = successors.some((t) => t.isCritical);

      if (hasCriticalSuccessor) {
        const chainLen = getFeedingChainDuration(tasks, task.id, true);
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

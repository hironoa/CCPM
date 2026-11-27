/**
 * 資源均し。
 *
 * 「1人の担当者は同時に1タスクしかできない」という制約をスケジュールへ反映し、その結果
 * 生じた依存を `resourcePredecessors` へ記録する。論理依存（`predecessors`）とは分けて
 * 持つため、再実行しても積み増さない。
 *
 * 呼び出し順に意味がある。`autoSchedule` は前回結果を捨ててから初回CPMで slack を求め、
 * その slack を割り当ての優先順位に使う。順序を入れ替えると結果が変わる。
 */
import { resolveLeafPredecessors } from "./dependencies.ts";
import type { Task } from "../types.ts";
import { addWorkingHoursMs, snapToWorkingDay } from "./calendar.ts";
import type { ScheduleInput } from "./types.ts";

const shouldUseDrivingPredecessor = (
  currentId: string | null,
  currentIsResourcePredecessor: boolean,
  candidateId: string,
  candidateIsResourcePredecessor: boolean,
): boolean => {
  if (currentId === null) return true;
  if (candidateIsResourcePredecessor !== currentIsResourcePredecessor) {
    return candidateIsResourcePredecessor;
  }
  return candidateId.localeCompare(currentId) < 0;
};

export const levelResources = (
  input: ScheduleInput,
  options?: { reduceEstimateRatio?: number },
): Task[] => {
    let tasks: Task[] = input.tasks.map((t) => ({
      ...t,
      resourcePredecessors: [],
      drivingPredecessorId: null,
    }));
    const parentTaskIds = new Set(
      tasks.map((t) => t.parentId).filter(Boolean),
    );

    if (options?.reduceEstimateRatio) {
      const ratio = options.reduceEstimateRatio / 100;
      tasks = tasks.map((t) => {
        if (t.type === "regular" && !parentTaskIds.has(t.id)) {
          const currentOrig = t.originalEstimate || t.duration;
          const newDuration = Math.max(
            1,
            Math.round(currentOrig * (1 - ratio)),
          );
          // 見積もりを短縮する。進捗や実績がある場合の影響はCCPMの観点からはリセットに近いが、
          // durationだけを削ることで、実際の配置（autoSchedule）で利用される。
          const safeProgress = t.progress || 0;
          const actual =
            t.actualDuration !== undefined
              ? t.actualDuration
              : t.duration * (safeProgress / 100);
          const newRemaining = Math.max(0, newDuration - actual);
          const newExpected = actual + newRemaining;
          const newProgress =
            newExpected > 0 ? (actual / newExpected) * 100 : 0;

          return {
            ...t,
            originalEstimate: currentOrig,
            duration: newDuration,
            remainingDuration: newRemaining,
            progress: Math.round(newProgress * 100) / 100,
          };
        }
        return t;
      });
    }

    const projectStart = input.projectStartDate.getTime();

    // 対象タスク（leafの regular タスクのみ対象）
    const regTasks = tasks.filter(
      (t) => t.type === "regular" && !parentTaskIds.has(t.id),
    );
    const taskMap = new Map(tasks.map((t) => [t.id, t]));

    // 親タスクが絡む先行は calculateSchedule と同じ読み替えで扱う。資源都合の依存は処理中に増える。
    const leafPredecessors = resolveLeafPredecessors(tasks);
    const getTaskPredecessorIds = (task: Task): string[] => [
      ...(leafPredecessors.get(task.id) ?? []),
      ...(task.resourcePredecessors ?? []),
    ];

    const inDegree = new Map<string, number>();
    const adj = new Map<string, string[]>(); // u -> list of v

    regTasks.forEach((t) => {
      inDegree.set(t.id, 0);
      adj.set(t.id, []);
    });

    regTasks.forEach((t) => {
      getTaskPredecessorIds(t).forEach((pid) => {
        if (adj.has(pid)) {
          adj.get(pid)!.push(t.id);
          inDegree.set(t.id, inDegree.get(t.id)! + 1);
        }
      });
    });

    const readyQueue: string[] = [];
    inDegree.forEach((deg, id) => {
      if (deg === 0) readyQueue.push(id);
    });

    const resourceAvail = new Map<string, number>();
    const finishTimes = new Map<string, number>();
    const lastResourceTask = new Map<string, string>();

    while (readyQueue.length > 0) {
      // Sort queue: slack昇順、duration降順、id昇順
      readyQueue.sort((a, b) => {
        const ta = taskMap.get(a)!;
        const tb = taskMap.get(b)!;
        const slackDiff = (ta.slack || 0) - (tb.slack || 0);
        if (slackDiff !== 0) return slackDiff;
        const durDiff = tb.duration - ta.duration;
        if (durDiff !== 0) return durDiff;
        return ta.id.localeCompare(tb.id);
      });

      const curId = readyQueue.shift()!;
      const task = taskMap.get(curId)!;

      const resKey = task.resourceId || "unassigned";

      // 同一リソースでの直前タスクへの依存関係を自動追加
      if (resKey !== "unassigned" && lastResourceTask.has(resKey)) {
        const prevId = lastResourceTask.get(resKey)!;
        if (!getTaskPredecessorIds(task).includes(prevId)) {
          task.resourcePredecessors = [
            ...(task.resourcePredecessors ?? []),
            prevId,
          ];
        }
      }

      // 駆動先行タスクは、稼働日への丸め前のESTで決める。
      let est = projectStart;
      let drivingPredecessorId: string | null = null;
      let drivingIsResourcePredecessor = false;
      getTaskPredecessorIds(task).forEach((pid) => {
        if (finishTimes.has(pid)) {
          const finishTime = finishTimes.get(pid)!;
          const previousEst = est;
          est = Math.max(est, finishTime);

          if (finishTime > previousEst) {
            drivingPredecessorId = pid;
            drivingIsResourcePredecessor =
              task.resourcePredecessors?.includes(pid) ?? false;
          } else if (finishTime === previousEst && finishTime > projectStart) {
            const candidateIsResourcePredecessor =
              task.resourcePredecessors?.includes(pid) ?? false;
            if (
              shouldUseDrivingPredecessor(
                drivingPredecessorId,
                drivingIsResourcePredecessor,
                pid,
                candidateIsResourcePredecessor,
              )
            ) {
              drivingPredecessorId = pid;
              drivingIsResourcePredecessor = candidateIsResourcePredecessor;
            }
          }
        }
      });

      const ravail = resKey === "unassigned"
        ? projectStart
        : resourceAvail.get(resKey) || projectStart;
      const estBeforeResource = est;
      est = Math.max(est, ravail);
      const lastResourceTaskId = resKey === "unassigned"
        ? undefined
        : lastResourceTask.get(resKey);
      if (ravail > estBeforeResource) {
        drivingPredecessorId = lastResourceTaskId ?? null;
        drivingIsResourcePredecessor =
          lastResourceTaskId !== undefined &&
          (task.resourcePredecessors?.includes(lastResourceTaskId) ?? false);
      } else if (
        ravail === estBeforeResource &&
        ravail > projectStart &&
        lastResourceTaskId !== undefined
      ) {
        const candidateIsResourcePredecessor =
          task.resourcePredecessors?.includes(lastResourceTaskId) ?? false;
        if (
          shouldUseDrivingPredecessor(
            drivingPredecessorId,
            drivingIsResourcePredecessor,
            lastResourceTaskId,
            candidateIsResourcePredecessor,
          )
        ) {
          drivingPredecessorId = lastResourceTaskId;
          drivingIsResourcePredecessor = candidateIsResourcePredecessor;
        }
      }

      task.drivingPredecessorId = drivingPredecessorId;
      est = snapToWorkingDay(est);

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

      const resourceInfo = input.resources.find((r) => r.id === resKey);
      const resProductivity = resourceInfo?.productivity || 1.0;
      const resCapacity = resourceInfo?.capacity;

      const requiredEffort = expectedDuration / resProductivity;
      const finishTime = addWorkingHoursMs(est, requiredEffort, resCapacity);

      task.manualStartDate = new Date(est);

      finishTimes.set(curId, finishTime);
      if (resKey !== "unassigned") {
        resourceAvail.set(resKey, finishTime);
        lastResourceTask.set(resKey, curId);
      }

      const neighbors = adj.get(curId) || [];
      neighbors.forEach((nid) => {
        const currentDeg = inDegree.get(nid)! - 1;
        inDegree.set(nid, currentDeg);
        if (currentDeg === 0) {
          readyQueue.push(nid);
        }
      });
    }


  return tasks;
};

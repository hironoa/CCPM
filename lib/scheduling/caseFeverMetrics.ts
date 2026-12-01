import type { DailyLog, Task, TaskStatusLog } from "../types.ts";
import { calculateRatioBufferHours, getProjectBufferStatus } from "./buffers.ts";
import { snapToWorkingDay } from "./calendar.ts";
import { extractCriticalChain } from "./criticalChain.ts";
import { resolveLeafPredecessors } from "./dependencies.ts";
import { getFeverScheduleAtDateIndexed } from "./feverMetrics.ts";
import type { getFeverMetrics } from "./feverMetrics.ts";
import type { ScheduleInput } from "./types.ts";

export type CaseFeverMetrics = ReturnType<typeof getFeverMetrics> & {
  caseId: string;
  name: string;
};

/** 入力の日付は再計算済みであること。 */
export const getCaseFeverMetrics = (input: ScheduleInput): CaseFeverMetrics[] => {
  const { tasks } = input;
  const byId = new Map(tasks.map(t => [t.id, t]));
  const chainMode = tasks.some(t => t.drivingPredecessorId !== undefined);
  // CPMは資源均し前には駆動先行を書き込まないため、未設定時だけここで導く。
  const leafPredecessors = chainMode ? new Map<string, string[]>() : resolveLeafPredecessors(tasks);
  const drivers = new Map(tasks.map(task => {
    if (chainMode) return [task.id, task.drivingPredecessorId] as const;
    const predecessors = [
      ...(leafPredecessors.get(task.id) ?? []),
      ...(task.resourcePredecessors ?? []),
    ].map(id => byId.get(id)).filter((pred): pred is Task => !!pred?.earlyFinish);
    let maxEarlyFinish = snapToWorkingDay((task.manualStartDate ?? input.projectStartDate).getTime());
    predecessors.forEach(pred => {
      const predFinish = snapToWorkingDay(pred.earlyFinish!.getTime());
      if (predFinish > maxEarlyFinish) maxEarlyFinish = predFinish;
    });
    // CPMと同じく、開始日を実際に決めた先行だけをチェーンに含める。
    const candidates = predecessors.filter(pred =>
      snapToWorkingDay(pred.earlyFinish!.getTime()) === maxEarlyFinish);
    candidates.sort((a, b) =>
      b.earlyFinish!.getTime() - a.earlyFinish!.getTime() ||
      Number(task.resourcePredecessors?.includes(b.id) ?? false) - Number(task.resourcePredecessors?.includes(a.id) ?? false) ||
      a.id.localeCompare(b.id));
    return [task.id, candidates[0]?.id ?? null] as const;
  }));
  const parents = new Set(tasks.map(t => t.parentId).filter(Boolean));
  const cases = tasks.filter(t => !t.parentId && t.type === "regular" && parents.has(t.id));
  return cases.map(caseTask => {
    const work = tasks.filter(task => {
      if (task.type !== "regular" || parents.has(task.id)) return false;
      const visited = new Set<string>();
      let parentId = task.parentId;
      while (parentId && !visited.has(parentId)) {
        if (parentId === caseTask.id) return true;
        visited.add(parentId);
        parentId = byId.get(parentId)?.parentId;
      }
      return false;
    });
    if (work.length === 0) {
      return {
        caseId: caseTask.id, name: caseTask.name, ccProgress: 0, projectBuffer: 0,
        consumedHours: 0, remainingBuffer: 0, bufferConsumption: 0,
        baselineFinish: 0, forecastFinish: 0,
      };
    }
    const workIds = new Set(work.map(t => t.id));
    // 案件外も逆走するが、終端候補と同着時の工数比較には自案件の作業だけを使う。
    const chainIds = new Set(extractCriticalChain(tasks.map(t => ({
      id: t.id, drivingPredecessorId: drivers.get(t.id),
      finishTime: workIds.has(t.id) ? (t.earlyFinish ?? input.projectStartDate).getTime() : -Infinity,
      duration: workIds.has(t.id) ? t.duration : 0,
    }))));
    const chain = work.filter(t => chainIds.has(t.id));
    const duration = chain.reduce((sum, t) => sum + t.duration, 0);
    const completed = chain.reduce((sum, t) => sum + t.duration * (t.progress || 0) / 100, 0);
    const projectBuffer = calculateRatioBufferHours(chain, input.bufferConfig.ratio);
    return {
      caseId: caseTask.id, name: caseTask.name,
      ccProgress: duration > 0 ? completed / duration * 100 : 0,
      projectBuffer,
      ...getProjectBufferStatus(work, projectBuffer, input.workingHoursPerDay, input.projectStartDate),
    };
  });
};

export const getCaseFeverMetricsAtDate = (
  input: ScheduleInput, dailyLogs: DailyLog[], statusLogs: TaskStatusLog[], date: string,
): CaseFeverMetrics[] => getCaseFeverMetrics(getFeverScheduleAtDateIndexed(input, dailyLogs, statusLogs, date));

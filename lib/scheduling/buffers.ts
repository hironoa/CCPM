/**
 * バッファの計算。
 *
 * CCPM は3種のバッファを持つ。プロジェクトバッファはクリティカルチェーンの末尾に置き、
 * 合流バッファはチェーン外の経路がチェーンへ合流する箇所に置く。
 *
 * ここに store.ts を import してはならない。循環参照になる。
 */
import { v4 as uuidv4 } from "uuid";

import type { BufferConfig, Task } from "../types.ts";

export const calculateProjectBufferHours = (
  tasks: Task[],
  bufferConfig: BufferConfig,
  workingHoursPerDay: number,
  projectStartDate: Date,
): number => {
    const pb = tasks.find((t) => t.type === "project_buffer");
    if (pb && pb.originalBufferDuration !== undefined) {
      return pb.originalBufferDuration;
    }

    const config = bufferConfig;

    // Compute total critical duration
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
        return totalPooledDuration * (config.ratio / 100);
      } else {
        // フォールバック: 削られていない場合は、現在のクリティカルパスの比率とする
        const totalCriticalDuration = criticalTasks.reduce(
          (acc, t) => acc + t.duration,
          0,
        );
        return totalCriticalDuration * (config.ratio / 100);
      }
    } else if (config.type === "hours") {
      return config.hours;
    } else if (config.type === "endDate" && config.endDate) {
      // Find max early finish of ALL tasks before project buffer
      let maxEarlyFinish = projectStartDate.getTime();
      const validPrecedingTasks = leafTasks.filter(
        (t) => t.type !== "project_buffer",
      );
      validPrecedingTasks.forEach((t) => {
        if (
          (t as any).baselineEarlyFinish &&
          (t as any).baselineEarlyFinish.getTime() > maxEarlyFinish
        ) {
          maxEarlyFinish = (t as any).baselineEarlyFinish.getTime();
        }
      });

      const endMs = config.endDate.getTime();
      // We add 1 day to endMs because selecting June 30th implies the buffer should INCLUDE June 30th completely.
      // So the absolute deadline is July 1st 00:00 local time.
      const adjustedEndMs = endMs + 24 * 60 * 60 * 1000;

      if (adjustedEndMs > maxEarlyFinish) {
        const daysDiff =
          (adjustedEndMs - maxEarlyFinish) / (24 * 60 * 60 * 1000);
        return Math.max(0, daysDiff * (workingHoursPerDay || 6));
      }
      return 0;
    }
    return 0;
};

/**
 * 既存の合流バッファを取り除き、それを指していた依存を元の先行タスクへ戻す。
 *
 * 自動配置を押すたびにバッファが増え続けるのを防ぐため、作り直す前に一度すべて消す。
 */
export const removeFeedingBuffers = (tasks: Task[]): Task[] => {
  // 既存の合流バッファを一旦削除（手動作成のものは残すかどうするか？ここでは「自動一括配置」なので、再配置のことも考え、合流バッファはすべて削除してから作り直すのがシンプルだが…一旦全て残し、足りないところに追加する形にする）
  // （完全自動配置ボタンを押すと増え続けるのを防ぐため、自動配置されたfeeding_bufferかどうかの区分が無いなら、一旦 feeding_buffer を全削除して作り直すのが安全）
  const state = { tasks };
  let currentTasks = tasks.map((t) => ({ ...t }));

  // Step 1: Remove completely auto-placed or all feeding buffers to reset (for simplicity, we remove all feeding buffers that have "合流バッファ" in their name, or ideally all feeding_buffer)
  currentTasks = currentTasks.filter((t) => t.type !== "feeding_buffer");
  // Also remove them from predecessors
  currentTasks.forEach((t) => {
    t.predecessors = t.predecessors.filter(
      (pid) =>
        !tasks.find(
          (ot) => ot.id === pid && ot.type === "feeding_buffer",
        ),
    );
    t.resourcePredecessors = (t.resourcePredecessors ?? []).filter(
      (pid) =>
        !tasks.find(
          (ot) => ot.id === pid && ot.type === "feeding_buffer",
        ),
    );
    // Restore original predecessors that were pointing to feeding buffers
    tasks
      .filter((ot) => ot.type === "feeding_buffer")
      .forEach((fb) => {
        if (
          tasks
            .find((ot) => ot.id === t.id)
            ?.predecessors.includes(fb.id)
        ) {
          // This task depended on FB. So it should depend on FB's predecessors.
          fb.predecessors.forEach((fbPred) => {
            if (!t.predecessors.includes(fbPred)) t.predecessors.push(fbPred);
          });
        }
      });
  });

  // Temp state to recalculate and find critical path without feeding buffers

  return currentTasks;
};

/**
 * チェーン外の経路がクリティカルへ合流する箇所に合流バッファを挿入する。
 *
 * 入力の `isCritical` と `slack` は、呼び出し前に再計算されている必要がある。
 * `removeFeedingBuffers` の直後に CPM を回してから呼ぶこと。順序を入れ替えると
 * 挿入位置が変わる。
 */
export const insertFeedingBuffers = (
  tasks: Task[],
  feedingBufferRatio: number,
  workingHoursPerDay: number,
): Task[] => {
  // Now get the freshly calculated slack/critical info
  const freshTasks = tasks;
  const ratio = feedingBufferRatio / 100;

  const newTasks = [...freshTasks];
  const bufferInsertions: { task: Task; afterId: string }[] = [];

  // Find non-critical leaf nodes that feed into a critical node
  freshTasks.forEach((task) => {
    // task is non-critical
    if (!task.isCritical && task.type === "regular") {
      // 合流バッファは論理依存を書き換えるため、候補も論理依存だけを対象にする。
      const successors = freshTasks.filter((t) =>
        t.predecessors.includes(task.id),
      );
      // If it feeds into AT LEAST ONE critical task
      const criticalSuccessors = successors.filter((t) => t.isCritical);
      if (criticalSuccessors.length > 0) {
        // Calculate depth (simply the duration of this task, or we could walk backwards)
        // Walk backwards to find max non-critical path length
        let maxLen = 0;
        const visited = new Set<string>();
        const walkBack = (tId: string): number => {
          if (visited.has(tId)) return 0;
          visited.add(tId);
          const node = freshTasks.find((x) => x.id === tId);
          if (!node || node.isCritical) return 0;
          let maxP = 0;
          node.predecessors.forEach((pid) => {
            maxP = Math.max(maxP, walkBack(pid));
          });
          return maxP + node.duration;
        };
        const chainLen = walkBack(task.id);
        // 合流バッファがクリティカルパスに影響を与えないよう、スラックの範囲内に収める（-0.5hして完全に0にならないようにする）
        const maxAllowedBuffer = Math.max(
          0,
          (task.slack || 0) * (workingHoursPerDay || 6) - 0.5,
        );
        const bufferDuration = Math.round(
          Math.min(chainLen * ratio, maxAllowedBuffer),
        );

        if (bufferDuration > 0) {
          const fbId = uuidv4();
          const fbTask: Task = {
            id: fbId,
            name: "合流バッファ (自動)",
            duration: bufferDuration,
            status: "todo",
            type: "feeding_buffer",
            predecessors: [task.id],
            resourcePredecessors: [],
            progress: 0,
            parentId: task.parentId, // keep it in the same group if possible
          };
          bufferInsertions.push({ task: fbTask, afterId: task.id });

          // Update the critical successors to depend on fb instead of task
          criticalSuccessors.forEach((cs) => {
            const succInNew = newTasks.find((x) => x.id === cs.id);
            if (succInNew) {
              succInNew.predecessors = succInNew.predecessors.filter(
                (p) => p !== task.id,
              );
              succInNew.predecessors.push(fbId);
            }
          });
        }
      }
    }
  });

  // Insert buffers immediately after their respective tasks in array
  bufferInsertions.forEach(({ task: fbTask, afterId }) => {
    const idx = newTasks.findIndex((t) => t.id === afterId);
    if (idx !== -1) {
      newTasks.splice(idx + 1, 0, fbTask);
    } else {
      newTasks.push(fbTask);
    }
  });


  return newTasks;
};

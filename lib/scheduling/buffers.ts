/**
 * バッファの計算。
 *
 * CCPM は3種のバッファを持つ。プロジェクトバッファはクリティカルチェーンの末尾に置き、
 * 合流バッファはチェーン外の経路がチェーンへ合流する箇所に置く。
 *
 * ここに store.ts を import してはならない。循環参照になる。
 */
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

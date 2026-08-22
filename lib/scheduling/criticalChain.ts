/**
 * クリティカルチェーンの抽出。
 *
 * 従来の判定は `isCritical = slack <= 0` という閾値だった。余裕がゼロのタスクの「集合」は
 * 求まっても、それらが1本の連続した経路をなす保証がない。クリティカルチェーンは集合では
 * なく経路なので、閾値では原理的に特定できない。
 *
 * 代わりに、各タスクの開始日を決めた先行タスク（駆動先行タスク）を1つ記録しておき、
 * 最後に終わるタスクからそれを逆にたどる。得られるのは必ず1本の連続した経路になる。
 *
 * 駆動先行タスクを記録するのは資源均し側の役目で、このモジュールは記録済みの結果を
 * 受け取って経路を取り出すことだけを行う。
 */

export interface ChainTask {
  id: string;
  /** このタスクの開始日を決めた先行タスク。プロジェクト開始に張り付いている場合は null */
  drivingPredecessorId?: string | null;
  /** 逆走の起点を選ぶために使う。エポックミリ秒 */
  finishTime: number;
  /** 終端が同着のときの比較に使う */
  duration: number;
}

interface ChainPath {
  ids: string[];
  totalDuration: number;
}

const reconstructPath = (
  terminalTask: ChainTask,
  tasksById: Map<string, ChainTask>,
): ChainPath => {
  const visitedIds = new Set<string>();
  const ids: string[] = [];
  let totalDuration = 0;
  let currentTask: ChainTask | undefined = terminalTask;

  while (currentTask && !visitedIds.has(currentTask.id)) {
    visitedIds.add(currentTask.id);
    ids.push(currentTask.id);
    totalDuration += currentTask.duration;

    if (currentTask.drivingPredecessorId == null) break;
    currentTask = tasksById.get(currentTask.drivingPredecessorId);
  }

  return {
    ids: ids.reverse(),
    totalDuration,
  };
};

/**
 * 最後に終わるタスクから駆動先行タスクを逆にたどり、クリティカルチェーンを返す。
 * 戻り値は経路順（先頭がチェーンの最も早いタスク、末尾が終端）。
 *
 * 終端の選び方は次の3段階。**最後のIDによる決着は省略できない。** 決定性がないと
 * 再計算のたびにチェーンが揺れ、指標として信用されなくなる。
 *
 * 1. `finishTime` が最大のもの
 * 2. 同着なら逆走して得られる経路の総 `duration` が最大のもの
 * 3. なお同着ならタスクIDの昇順
 */
export const extractCriticalChain = (tasks: ChainTask[]): string[] => {
  if (tasks.length === 0) return [];

  const tasksById = new Map(tasks.map((task) => [task.id, task]));
  let latestFinishTime = tasks[0].finishTime;

  tasks.slice(1).forEach((task) => {
    if (task.finishTime > latestFinishTime) {
      latestFinishTime = task.finishTime;
    }
  });

  const terminalTasks = tasks.filter(
    (task) => task.finishTime === latestFinishTime,
  );
  let selectedTerminalTask = terminalTasks[0];
  let selectedPath = reconstructPath(selectedTerminalTask, tasksById);

  terminalTasks.slice(1).forEach((terminalTask) => {
    const path = reconstructPath(terminalTask, tasksById);
    const hasLongerDuration = path.totalDuration > selectedPath.totalDuration;
    const hasSmallerIdAtSameDuration =
      path.totalDuration === selectedPath.totalDuration &&
      terminalTask.id < selectedTerminalTask.id;

    if (hasLongerDuration || hasSmallerIdAtSameDuration) {
      selectedTerminalTask = terminalTask;
      selectedPath = path;
    }
  });

  return selectedPath.ids;
};

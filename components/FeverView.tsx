"use client";
import { useStore } from "@/lib/store";
import {
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Scatter,
  ComposedChart,
  ReferenceDot,
} from "recharts";

export default function FeverView() {
  const {
    tasks,
    bufferConfig,
    setBufferConfig,
    getProjectBufferHours,
    feverZones,
    setFeverZones,
    dailyLogs,
    taskStatusLogs,
  } = useStore();

  const leafTasks = tasks.filter(
    (t) => !tasks.some((p) => p.parentId === t.id),
  );
  const criticalTasks = leafTasks.filter(
    (t) => t.isCritical && t.type === "regular",
  );

  // CCPM Project Buffer is based on configured ratio (default 50%)
  const totalCriticalDuration = criticalTasks.reduce(
    (acc, t) => acc + t.duration,
    0,
  );
  const projectBuffer = getProjectBufferHours();

  // Calculate Progress and Buffer Consumption
  let completedCritical = 0;
  let delay = 0;

  leafTasks.forEach((t) => {
    if (t.isCritical && t.type === "regular") {
      completedCritical += t.duration * ((t.progress || 0) / 100);

      const actual =
        t.actualDuration !== undefined
          ? t.actualDuration
          : t.duration * ((t.progress || 0) / 100);
      const remaining =
        t.remainingDuration !== undefined
          ? t.remainingDuration
          : Math.max(0, t.duration - actual);
      const expectedTotal = actual + remaining;
      const taskDelay = expectedTotal - t.duration;

      if (taskDelay > 0) delay += taskDelay;
    }
  });

  const ccProgress =
    totalCriticalDuration > 0
      ? (completedCritical / totalCriticalDuration) * 100
      : 0;
  const bufferConsumption =
    projectBuffer > 0 ? (delay / projectBuffer) * 100 : 0;

  const getYValues = (x: number) => {
    const f = x / 100;
    const greenY =
      feverZones.startYellow +
      (feverZones.endYellow - feverZones.startYellow) * f;
    const warningY =
      feverZones.startRed + (feverZones.endRed - feverZones.startRed) * f;

    return {
      x,
      yGreen: greenY,
      yYellow: Math.max(0, warningY - greenY),
      yRed: Math.max(0, 100 - warningY),
    };
  };

  const chartData = [
    getYValues(0),
    getYValues(20),
    getYValues(50),
    getYValues(100),
  ];

  // Dynamically calculate history data per day based on historical logs
  const allDates = Array.from(
    new Set([
      ...dailyLogs.map((l) => l.date),
      ...taskStatusLogs.map((l) => l.date),
    ]),
  ).sort();

  const historyData = allDates.map((dateStr) => {
    let histCompletedCritical = 0;
    let histDelay = 0;

    leafTasks.forEach((t) => {
      if (t.isCritical && t.type === "regular") {
        const taskDailyLogs = dailyLogs.filter(
          (l) => l.taskId === t.id && l.date <= dateStr,
        );
        const actual = taskDailyLogs.reduce((acc, l) => acc + l.hours, 0);

        const pastStatusLogs = taskStatusLogs
          .filter((l) => l.taskId === t.id && l.date <= dateStr)
          .sort((a, b) => b.date.localeCompare(a.date));

        let remaining = 0;
        if (pastStatusLogs.length > 0) {
          const latestStatusDate = pastStatusLogs[0].date;
          const consumedAfterStatus = taskDailyLogs
            .filter((l) => l.date > latestStatusDate)
            .reduce((acc, l) => acc + l.hours, 0);
          remaining = Math.max(
            0,
            pastStatusLogs[0].remainingDuration - consumedAfterStatus,
          );
        } else {
          remaining = Math.max(0, t.duration - actual);
        }

        const expectedTotal = actual + remaining;
        const progressPct = expectedTotal > 0 ? actual / expectedTotal : 0;

        histCompletedCritical += t.duration * progressPct;

        const taskDelay = expectedTotal - t.duration;
        if (taskDelay > 0) histDelay += taskDelay;
      }
    });

    const histCcProgress =
      totalCriticalDuration > 0
        ? (histCompletedCritical / totalCriticalDuration) * 100
        : 0;
    const histBufferConsumption =
      projectBuffer > 0 ? (histDelay / projectBuffer) * 100 : 0;

    return {
      x: histCcProgress,
      y: histBufferConsumption,
      date: dateStr,
    };
  });

  const remainingBuffer = projectBuffer - delay;

  return (
    <div className="flex flex-col h-full bg-white relative">
      <div className="absolute top-4 right-4 z-10 flex flex-wrap items-center justify-end gap-4 pointer-events-none">
        <div className="flex flex-wrap items-center gap-4 pointer-events-auto">
          <div className="flex items-center gap-2">
            <label className="text-xs text-slate-500 font-medium bg-white/80 px-1 rounded">
              ゾーン設定:
            </label>
            <div className="flex items-center gap-1.5 bg-white/90 border border-slate-200 rounded px-2 py-1 text-xs shadow-sm backdrop-blur-sm">
              <div className="w-2 h-2 rounded-full bg-red-500"></div>
              開始{" "}
              <input
                type="number"
                value={feverZones.startRed}
                onChange={(e) =>
                  setFeverZones({ startRed: Number(e.target.value) || 0 })
                }
                className="w-8 text-right outline-none font-mono text-slate-700 bg-transparent"
              />
              % 完了{" "}
              <input
                type="number"
                value={feverZones.endRed}
                onChange={(e) =>
                  setFeverZones({ endRed: Number(e.target.value) || 0 })
                }
                className="w-8 text-right outline-none font-mono text-slate-700 bg-transparent"
              />
              %
            </div>
            <div className="flex items-center gap-1.5 bg-white/90 border border-slate-200 rounded px-2 py-1 text-xs shadow-sm backdrop-blur-sm">
              <div className="w-2 h-2 rounded-full bg-yellow-500"></div>
              開始{" "}
              <input
                type="number"
                value={feverZones.startYellow}
                onChange={(e) =>
                  setFeverZones({ startYellow: Number(e.target.value) || 0 })
                }
                className="w-8 text-right outline-none font-mono text-slate-700 bg-transparent"
              />
              % 完了{" "}
              <input
                type="number"
                value={feverZones.endYellow}
                onChange={(e) =>
                  setFeverZones({ endYellow: Number(e.target.value) || 0 })
                }
                className="w-8 text-right outline-none font-mono text-slate-700 bg-transparent"
              />
              %
            </div>
          </div>
        </div>
      </div>
      <div className="flex-1 p-4 sm:p-6 flex flex-col items-center w-full max-w-5xl mx-auto pt-16">
        <div className="flex items-start justify-between mb-4 text-sm">
          <div className="flex gap-4 text-slate-600">
            <div className="flex items-center gap-1">
              <div className="w-3 h-3 rounded-full bg-green-500"></div> 安全
              (Green)
            </div>
            <div className="flex items-center gap-1">
              <div className="w-3 h-3 rounded-full bg-yellow-500"></div> 注意
              (Yellow)
            </div>
            <div className="flex items-center gap-1">
              <div className="w-3 h-3 rounded-full bg-red-500"></div> 危険 (Red)
            </div>
          </div>
          <div className="flex gap-4">
            <span className="bg-slate-100 px-3 py-1 rounded font-mono text-xs font-bold">
              進捗: {ccProgress.toFixed(1)}%
            </span>
            <span className="bg-slate-100 px-3 py-1 rounded font-mono text-xs font-bold whitespace-nowrap hidden md:inline">
              プロジェクトバッファ: {projectBuffer.toFixed(1)}h
            </span>
            <span className="bg-slate-100 px-3 py-1 rounded font-mono text-xs font-bold whitespace-nowrap">
              残バッファ:{" "}
              <span
                className={
                  remainingBuffer < 0 ? "text-red-600" : "text-blue-600"
                }
              >
                {remainingBuffer.toFixed(1)}h
              </span>
            </span>
            <span className="bg-slate-100 px-3 py-1 rounded font-mono text-xs font-bold text-red-600 hidden lg:inline">
              消費: {bufferConsumption.toFixed(1)}%
            </span>
          </div>
        </div>
        <div className="flex-1 w-full relative pt-4 pr-6">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart margin={{ top: 20, right: 30, left: 0, bottom: 20 }}>
              <CartesianGrid strokeDasharray="3 3" opacity={0.5} />
              <XAxis
                type="number"
                dataKey="x"
                domain={[0, 100]}
                label={{
                  value: "クリティカルチェーン進捗 (%)",
                  position: "bottom",
                  offset: 0,
                }}
              />
              <YAxis
                type="number"
                domain={[0, 100]}
                label={{
                  value: "バッファ消費 (%)",
                  angle: -90,
                  position: "insideLeft",
                }}
              />
              <Tooltip
                cursor={{ strokeDasharray: "3 3" }}
                formatter={(value: any, name: any, props: any) => {
                  if (name === "消費")
                    return [`${Number(value).toFixed(1)}%`, "バッファ消費"];
                  return [`${Number(value).toFixed(1)}%`, name];
                }}
                labelFormatter={(label, payload) => {
                  if (
                    payload &&
                    payload.length > 0 &&
                    payload[0].payload.date
                  ) {
                    return `進捗: ${Number(label).toFixed(1)}% (${payload[0].payload.date})`;
                  }
                  return `進捗: ${Number(label).toFixed(1)}%`;
                }}
              />

              {/* Stacked areas to form the background zones */}
              <Area
                data={chartData}
                type="monotone"
                dataKey="yGreen"
                stackId="1"
                stroke="none"
                fill="#22c55e"
                fillOpacity={0.2}
                activeDot={false}
                isAnimationActive={false}
              />
              <Area
                data={chartData}
                type="monotone"
                dataKey="yYellow"
                stackId="1"
                stroke="none"
                fill="#eab308"
                fillOpacity={0.2}
                activeDot={false}
                isAnimationActive={false}
              />
              <Area
                data={chartData}
                type="monotone"
                dataKey="yRed"
                stackId="1"
                stroke="none"
                fill="#ef4444"
                fillOpacity={0.2}
                activeDot={false}
                isAnimationActive={false}
              />

              {historyData.length > 0 && (
                <Scatter
                  data={historyData}
                  name="消費"
                  line={{ stroke: "#2563eb", strokeWidth: 2 }}
                  shape="circle"
                  fill="#2563eb"
                />
              )}

              <ReferenceDot
                x={ccProgress}
                y={bufferConsumption}
                r={6}
                fill="#eab308"
                stroke="#ffffff"
                strokeWidth={2}
              />
              <ReferenceDot
                x={ccProgress}
                y={bufferConsumption}
                r={12}
                fill="#eab308"
                fillOpacity={0.3}
                stroke="none"
              />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
}

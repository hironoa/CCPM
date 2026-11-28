import assert from "node:assert/strict";
import test from "node:test";
import { buildProjectPayload } from "./projectPayload.ts";

test("workingHoursPerDayを含む共有payloadを生成する", () => {
  const payload = buildProjectPayload({
    tasks: [],
    resources: [],
    dailyLogs: [],
    taskStatusLogs: [],
    dailyScrumRecords: {},
    countermeasures: [],
  nonTaskLogs: [],
    feverHistory: [],
    feverZones: {
      startRed: 10,
      startYellow: 5,
      endRed: 80,
      endYellow: 60,
    },
    bufferConfig: {
      type: "ratio",
      ratio: 50,
      hours: 80,
      endDate: null,
      feedingBufferRatio: 50,
      feedingBufferMode: "task",
    },
    projectStartDate: new Date("2026-07-02T00:00:00.000Z"),
    workingHoursPerDay: 7,
    ganttSettings: {
      viewMode: "wbs",
      columns: [],
      collapsedTasks: [],
      selectedResources: [],
    },
  });

  assert.equal(payload.workingHoursPerDay, 7);
  assert.equal(payload.projectStartDate, "2026-07-02T00:00:00.000Z");
});

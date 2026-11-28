import type { State } from "./store";

export type ProjectPayloadInput = Pick<
  State,
  | "tasks"
  | "resources"
  | "dailyLogs"
  | "taskStatusLogs"
  | "dailyScrumRecords"
  | "countermeasures"
  | "nonTaskLogs"
  | "feverHistory"
  | "feverZones"
  | "bufferConfig"
  | "projectStartDate"
  | "workingHoursPerDay"
  | "ganttSettings"
>;

export const buildProjectPayload = (input: ProjectPayloadInput) => ({
  tasks: input.tasks,
  resources: input.resources,
  dailyLogs: input.dailyLogs,
  taskStatusLogs: input.taskStatusLogs,
  dailyScrumRecords: input.dailyScrumRecords,
  countermeasures: input.countermeasures,
  nonTaskLogs: input.nonTaskLogs,
  feverHistory: input.feverHistory,
  feverZones: input.feverZones,
  bufferConfig: input.bufferConfig,
  projectStartDate: input.projectStartDate.toISOString(),
  workingHoursPerDay: input.workingHoursPerDay,
  ganttSettings: input.ganttSettings,
});

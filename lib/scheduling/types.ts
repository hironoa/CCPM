import type { BufferConfig, Resource, Task } from "../types.ts";

export interface ScheduleInput {
  tasks: Task[];
  resources: Resource[];
  projectStartDate: Date;
  workingHoursPerDay: number;
  bufferConfig: BufferConfig;
}

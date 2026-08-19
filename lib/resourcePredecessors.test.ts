import assert from "node:assert/strict";
import test from "node:test";

import {
  type ProjectVersion,
  type Resource,
  type Task,
  useStore,
} from "./store.ts";

const projectStartDate = new Date(2026, 0, 5);

const resource = (id: string): Resource => ({
  id,
  name: id,
  capacity: 8,
});

const task = (id: string, resourceId: string): Task => ({
  id,
  name: id,
  duration: 8,
  status: "todo",
  type: "regular",
  predecessors: [],
  resourceId,
  progress: 0,
});

const resetStore = (tasks: Task[], resources: Resource[]) => {
  useStore.setState({
    tasks,
    resources,
    versions: [],
    projectStartDate,
    workingHoursPerDay: 8,
    saveData: async () => undefined,
    saveUserPreferences: () => undefined,
  });
};

test("autoScheduleを連続実行しても資源由来の依存を積み増さない", () => {
  resetStore([task("task-a", "resource-1"), task("task-b", "resource-1")], [
    resource("resource-1"),
  ]);

  useStore.getState().autoSchedule();
  useStore.getState().autoSchedule();

  const scheduled = useStore.getState().tasks.find((item) => item.id === "task-b");
  assert.deepEqual(scheduled?.predecessors, []);
  assert.deepEqual(scheduled?.resourcePredecessors, ["task-a"]);
});

test("担当者を変更して再実行すると以前の担当者由来の資源依存を消す", () => {
  resetStore(
    [
      task("task-a", "resource-1"),
      task("task-b", "resource-1"),
      task("task-c", "resource-2"),
    ],
    [resource("resource-1"), resource("resource-2")],
  );

  useStore.getState().autoSchedule();
  assert.deepEqual(
    useStore.getState().tasks.find((item) => item.id === "task-b")
      ?.resourcePredecessors,
    ["task-a"],
  );

  useStore.setState((state) => ({
    tasks: state.tasks.map((item) =>
      item.id === "task-b" ? { ...item, resourceId: "resource-2" } : item,
    ),
  }));
  useStore.getState().autoSchedule();

  const rescheduled = useStore.getState().tasks;
  assert.deepEqual(
    rescheduled.find((item) => item.id === "task-b")?.resourcePredecessors,
    [],
  );
  assert.deepEqual(
    rescheduled.find((item) => item.id === "task-c")?.resourcePredecessors,
    ["task-b"],
  );
});

test("resourcePredecessorsのない旧バージョンを復元すると空配列で補う", () => {
  resetStore([], [resource("resource-1")]);
  const legacyVersion: ProjectVersion = {
    id: "legacy-version",
    timestamp: "2026-01-05T00:00:00.000Z",
    author: "tester",
    message: "legacy",
    data: {
      tasks: [task("legacy-task", "resource-1")],
      resources: [resource("resource-1")],
      projectStartDate,
    },
  };
  useStore.setState({ versions: [legacyVersion] });

  useStore.getState().restoreVersion("legacy-version");

  assert.deepEqual(
    useStore.getState().tasks.find((item) => item.id === "legacy-task")
      ?.resourcePredecessors,
    [],
  );
});

test("deleteTaskは資源由来の依存からも削除対象IDを取り除く", () => {
  const predecessor = task("predecessor", "resource-1");
  const successor: Task = {
    ...task("successor", "resource-1"),
    predecessors: [predecessor.id],
    resourcePredecessors: [predecessor.id],
  };
  resetStore([predecessor, successor], [resource("resource-1")]);

  useStore.getState().deleteTask(predecessor.id);

  const remaining = useStore.getState().tasks.find((item) => item.id === "successor");
  assert.deepEqual(remaining?.predecessors, []);
  assert.deepEqual(remaining?.resourcePredecessors, []);
});

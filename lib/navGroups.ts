export type NavItemId =
  | "today"
  | "meeting"
  | "watch"
  | "dashboard"
  | "wbs"
  | "pert"
  | "resources"
  | "gantt"
  | "kanban"
  | "timesheet"
  | "scrum"
  | "evm"
  | "fever"
  | "logs"
  | "versions"
  | "conflicts";

export interface NavGroup {
  label: string | null;
  items: NavItemId[];
}

export const NAV_GROUPS: readonly NavGroup[] = [
  { label: null, items: ["today", "meeting", "watch", "dashboard"] },
  { label: "計画", items: ["wbs", "pert", "gantt"] },
  { label: "実行", items: ["kanban", "timesheet", "scrum"] },
  { label: "進捗", items: ["resources", "evm", "fever"] },
  { label: "履歴と保守", items: ["logs", "versions", "conflicts"] },
];

export const ALL_NAV_ITEM_IDS: readonly NavItemId[] = NAV_GROUPS.flatMap(
  (group) => group.items,
);

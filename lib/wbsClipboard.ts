interface AssigneeResource {
  id: string;
  name: string;
}

export const resolveAssigneePaste = (
  value: string,
  resources: AssigneeResource[],
): string | undefined | null => {
  if (value === "" || value === "未割当") return undefined;
  return resources.find((resource) => resource.name === value)?.id ?? null;
};

export interface AssigneeOption { id: string; name: string }

export const normalizeAssigneeName = (name: string): string => name.normalize("NFKC").trim().toLowerCase();

export const filterAssignees = <T extends AssigneeOption>(resources: readonly T[], text: string): T[] =>
  resources.filter((resource) => normalizeAssigneeName(resource.name).includes(normalizeAssigneeName(text)));

export type AssigneeResolution =
  | { kind: "unchanged" }
  | { kind: "assign"; resourceId: string | undefined }
  | { kind: "create"; name: string };

/** selectedId の空文字は、明示的に選んだ「未割当」。未選択は null。 */
export const resolveAssigneeDraft = (
  text: string, resources: readonly AssigneeOption[], currentId?: string, selectedId: string | null = null,
  options: { exactOnly?: boolean } = {},
): AssigneeResolution => {
  const name = text.trim();
  const normalized = normalizeAssigneeName(name);
  const resource = selectedId !== null
    ? resources.find((item) => item.id === selectedId)
    : resources.find((item) => normalizeAssigneeName(item.name) === normalized)
      ?? (options.exactOnly ? undefined : filterAssignees(resources, name)[0]);
  const resourceId = selectedId === "" || (selectedId === null && (!normalized || normalized === "未割当")) ? undefined : resource?.id;
  if (selectedId === null && normalized && normalized !== "未割当" && !resource) return { kind: "create", name };
  return resourceId === currentId ? { kind: "unchanged" } : { kind: "assign", resourceId };
};

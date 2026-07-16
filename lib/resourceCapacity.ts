export function parseResourceCapacityDraft(value: string): number | null {
  if (value.trim() === "") return null;

  const capacity = Number(value);
  return Number.isFinite(capacity) && capacity >= 1 ? capacity : null;
}

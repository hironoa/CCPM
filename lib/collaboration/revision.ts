import type { RevisionVector } from "./types.ts";

export type RevisionOrder = "before" | "equal" | "after" | "concurrent";

export function compareRevision(
  left: RevisionVector,
  right: RevisionVector,
): RevisionOrder {
  let leftGreater = false;
  let rightGreater = false;
  const devices = new Set([...Object.keys(left), ...Object.keys(right)]);

  for (const device of Array.from(devices)) {
    const leftValue = left[device] ?? 0;
    const rightValue = right[device] ?? 0;
    if (leftValue > rightValue) leftGreater = true;
    if (leftValue < rightValue) rightGreater = true;
  }

  if (leftGreater && rightGreater) return "concurrent";
  if (leftGreater) return "after";
  if (rightGreater) return "before";
  return "equal";
}

export const revisionIncludes = (
  containing: RevisionVector,
  contained: RevisionVector,
): boolean => {
  const order = compareRevision(containing, contained);
  return order === "after" || order === "equal";
};

export const incrementRevision = (
  revision: RevisionVector,
  deviceId: string,
): RevisionVector => ({
  ...revision,
  [deviceId]: (revision[deviceId] ?? 0) + 1,
});

export function mergeRevisions(...revisions: RevisionVector[]): RevisionVector {
  const merged: RevisionVector = {};
  for (const revision of revisions) {
    for (const [deviceId, sequence] of Object.entries(revision)) {
      merged[deviceId] = Math.max(merged[deviceId] ?? 0, sequence);
    }
  }
  return merged;
}

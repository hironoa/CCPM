export const MAX_UNPINNED_VERSIONS = 50;
export const MAX_PINNED_VERSIONS = 20;

export const pruneVersions = <T extends { pinned?: boolean }>(
  versions: T[],
): T[] => {
  let unpinnedRemaining = MAX_UNPINNED_VERSIONS;
  const retained: T[] = [];

  for (let index = versions.length - 1; index >= 0; index -= 1) {
    const version = versions[index];
    if (version.pinned || unpinnedRemaining > 0) {
      retained.push(version);
      if (!version.pinned) unpinnedRemaining -= 1;
    }
  }

  return retained.reverse();
};

export const countPinned = (versions: { pinned?: boolean }[]): number =>
  versions.filter((version) => version.pinned).length;

export const canPinMore = (versions: { pinned?: boolean }[]): boolean =>
  countPinned(versions) < MAX_PINNED_VERSIONS;

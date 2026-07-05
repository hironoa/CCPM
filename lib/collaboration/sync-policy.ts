export const nextPollDelay = (
  baseDelayMs: number,
  state: { hidden: boolean; failures: number },
) => {
  const visibleDelay = Math.min(
    30000,
    baseDelayMs * 2 ** Math.max(0, state.failures),
  );
  return state.hidden ? Math.max(10000, visibleDelay) : visibleDelay;
};

export interface LockRequestOptions {
  mode: "exclusive";
  signal: AbortSignal;
}

export interface LockManagerPort {
  request<T>(
    name: string,
    options: LockRequestOptions,
    callback: () => Promise<T> | T,
  ): Promise<T>;
}

const browserLockManager = (): LockManagerPort => {
  if (typeof navigator === "undefined" || !("locks" in navigator)) {
    return { request: async (_name, _options, callback) => callback() };
  }
  return navigator.locks as unknown as LockManagerPort;
};

export async function withDeviceLock<T>(
  name: string,
  work: () => Promise<T>,
  timeoutMs = 2000,
  lockManager: LockManagerPort = browserLockManager(),
): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await lockManager.request(
      name,
      { mode: "exclusive", signal: controller.signal },
      work,
    );
  } finally {
    clearTimeout(timer);
  }
}

import { normalizeAssigneeName } from "./assigneeInput.ts";
import { describeError, notify } from "./notifications.ts";
import { loadTodayResourceId, preferenceKey, saveTodayResourceId } from "./preferences.ts";
import type { Resource } from "./types.ts";
import { useStore } from "./store.ts";

const selectedResources = new Map<string, string>();

const browserStorage = (): Storage | null => {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
};

/** 重複した紐づけがある旧データでも、この画面で選んだ担当者を優先する。 */
export const resolveTodayResourceId = (
  resources: Pick<Resource, "id" | "globalUserId">[], userId: string, projectId: string | null,
): string | null => {
  if (!userId || !projectId) return null;
  const storage = browserStorage();
  const selectedId = selectedResources.get(preferenceKey(userId, projectId))
    ?? (storage ? loadTodayResourceId(storage, userId, projectId) : null);
  const assigned = resources.filter(resource => resource.globalUserId === userId);
  if (assigned.some(resource => resource.id === selectedId)) return selectedId ?? null;
  // まだ選んでいない重複データは、勝手に先頭を選ばず本人に選んでもらう。
  return assigned.length === 1 ? assigned[0].id : null;
};

const pendingSelections = new Map<string, Promise<boolean>>();

/** 既存の利用者・担当者アクションで対応づけてから利用者を切り替える。 */
export const selectTodayResource = (resourceId: string): Promise<boolean> => {
  const initial = useStore.getState();
  const resource = initial.resources.find(item => item.id === resourceId);
  if (!initial.currentProjectId || !resource) return Promise.resolve(false);
  const key = JSON.stringify([initial.currentProjectId, resourceId]);
  const pending = pendingSelections.get(key);
  if (pending) return pending;

  // 一度離れて同じプロジェクトに戻った場合も、古い選択を適用しない。
  let cancelled = false;
  const unsubscribe = useStore.subscribe(state => {
    if (state.currentProjectId !== initial.currentProjectId) cancelled = true;
  });
  const selection = Promise.resolve().then(async () => {
    if (cancelled) return false;
    const state = useStore.getState();
    const user = state.globalUsers.find(item => item.id === resource.globalUserId)
      ?? state.globalUsers.find(item => normalizeAssigneeName(item.name) === normalizeAssigneeName(resource.name)
        && !state.resources.some(other => other.id !== resourceId && other.globalUserId === item.id))
      ?? await state.addGlobalUser({ name: resource.name, defaultCapacity: resource.capacity });
    if (cancelled) return false;
    const latest = useStore.getState();
    const currentResource = latest.resources.find(item => item.id === resourceId);
    if (!currentResource) return false;
    if (currentResource.globalUserId !== user.id) latest.updateResource(resourceId, { globalUserId: user.id });
    selectedResources.set(preferenceKey(user.id, initial.currentProjectId!), resourceId);
    const storage = browserStorage();
    if (storage) saveTodayResourceId(storage, user.id, initial.currentProjectId!, resourceId);
    useStore.getState().setCurrentUserId(user.id);
    return true;
  }).catch(error => {
    if (!cancelled) notify({ tone: "error", message: "担当者を選べませんでした。もう一度選んでください。", detail: describeError(error) });
    return false;
  }).finally(() => {
    unsubscribe();
    pendingSelections.delete(key);
  });
  pendingSelections.set(key, selection);
  return selection;
};

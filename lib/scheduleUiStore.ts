import { create } from "zustand";

// 自動計画ダイアログだけの一時状態。保存・Undo の対象にはしない。
export const useScheduleUiStore = create<{
  isOpen: boolean;
  openSchedule: () => void;
  closeSchedule: () => void;
}>((set) => ({
  isOpen: false,
  openSchedule: () => set({ isOpen: true }),
  closeSchedule: () => set({ isOpen: false }),
}));

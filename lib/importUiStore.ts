import { create } from "zustand";

// 一時的なダイアログ状態。プロジェクトの保存・Undo の対象にはしない。
export const useImportUiStore = create<{
  isOpen: boolean;
  initialText: string;
  openImport: (text?: string) => void;
  closeImport: () => void;
}>((set) => ({
  isOpen: false,
  initialText: "",
  openImport: (text = "") => set({ isOpen: true, initialText: text }),
  closeImport: () => set({ isOpen: false, initialText: "" }),
}));

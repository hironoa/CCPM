import { PersistenceAdapter } from "./types";

const LOCAL_STORAGE_KEY = "applet-ccpm-data";

export class LocalStorageAdapter implements PersistenceAdapter {
  id = "local";
  name = "ローカル（ブラウザ）";
  description = "現在のブラウザ内にデータを保存します。共有はできません。";

  isReady(): boolean {
    return typeof window !== "undefined";
  }

  async load(): Promise<any | null> {
    if (typeof window === "undefined") return null;
    const stored = localStorage.getItem(LOCAL_STORAGE_KEY);
    if (!stored) return null;
    try {
      return JSON.parse(stored);
    } catch (e) {
      console.error("ローカルストレージのパースに失敗しました", e);
      return null;
    }
  }

  async save(data: any): Promise<void> {
    if (typeof window === "undefined") return;
    try {
      localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(data));
    } catch (e) {
      console.error("ローカルストレージへの保存に失敗しました", e);
    }
  }
}

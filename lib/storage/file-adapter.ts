import { PersistenceAdapter } from "./types";

export class FileStorageAdapter implements PersistenceAdapter {
  id = "file";
  name = "ローカルファイル / 共有フォルダ";
  description = "PC上のファイル、またはネットワーク共有フォルダ上のファイルを指定して保存・同期します。";

  private fileHandle: FileSystemFileHandle | null = null;
  private isConnecting = false;

  isReady(): boolean {
    return this.fileHandle !== null;
  }

  async connect(): Promise<void> {
    if (typeof window === "undefined" || !("showOpenFilePicker" in window)) {
      alert("お使いのブラウザはFile System Access APIをサポートしていません。別のブラウザをお試しください。");
      return;
    }

    if (this.isConnecting) return;
    this.isConnecting = true;

    try {
      // ユーザーにファイルを選択させる（新規作成もできるよう、OpenFilePickerではなくSaveFilePickerを使うか、あるいは Open してなければ New にするか）
      // ここでは既存のファイルを開く、または新規作成を想定しますが、
      // データの「読み込み先」かつ「保存先」として指定させます。
      
      const handles = await (window as any).showOpenFilePicker({
        multiple: false,
        types: [
          {
            description: "JSON Data File",
            accept: { "application/json": [".json"] },
          },
        ],
      });
      
      if (handles && handles.length > 0) {
         this.fileHandle = handles[0];
      }
    } catch (e: any) {
      // Cancelled by user
      console.warn("ファイル選択がキャンセルされました", e);
    } finally {
      this.isConnecting = false;
    }
  }

  // 新規ファイルを作成してそこを永続化先に指定する
  async connectNew(): Promise<void> {
    if (typeof window === "undefined" || !("showSaveFilePicker" in window)) {
       alert("お使いのブラウザはサポートしていません。");
       return;
    }
    
    try {
      const handle = await (window as any).showSaveFilePicker({
        suggestedName: "ccpm_data.json",
        types: [
          {
             description: "JSON Data File",
             accept: { "application/json": [".json"] },
          }
        ]
      });
      this.fileHandle = handle;
    } catch (e: any) {
       console.warn("新規作成がキャンセルされました", e);
    }
  }

  async load(): Promise<any | null> {
    if (!this.fileHandle) return null;
    
    try {
       // 権限確認
       const options = { mode: 'read' as const };
       if ((await (this.fileHandle as any).queryPermission(options)) !== 'granted') {
          await (this.fileHandle as any).requestPermission(options);
       }
       
       const file = await this.fileHandle.getFile();
       const text = await file.text();
       if (!text) return null;
       return JSON.parse(text);
    } catch (e) {
       console.error("ファイル読み込みに失敗しました", e);
       return null;
    }
  }

  async save(data: any): Promise<void> {
    if (!this.fileHandle) return;
    try {
      // 権限確認
      const options = { mode: 'readwrite' as const };
      if ((await (this.fileHandle as any).queryPermission(options)) !== 'granted') {
         await (this.fileHandle as any).requestPermission(options);
      }
      
      const writable = await (this.fileHandle as any).createWritable();
      await writable.write(JSON.stringify(data, null, 2));
      await writable.close();
    } catch (e) {
      console.error("ファイルへの保存に失敗しました", e);
    }
  }
}

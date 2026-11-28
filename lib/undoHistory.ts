/** React・ストアに依存しない、メモリ上だけの履歴。Dateも複製して保持する。 */
export class UndoHistory<T> {
  private past: T[] = [];
  private future: T[] = [];

  get canUndo(): boolean { return this.past.length > 0; }
  get canRedo(): boolean { return this.future.length > 0; }

  push(snapshot: T): void {
    this.past.push(structuredClone(snapshot));
    if (this.past.length > 50) this.past.shift();
    this.future = [];
  }

  undo(current: T): T | undefined {
    if (!this.canUndo) return undefined;
    this.future.push(structuredClone(current));
    return this.past.pop();
  }

  redo(current: T): T | undefined {
    if (!this.canRedo) return undefined;
    this.past.push(structuredClone(current));
    return this.future.pop();
  }

  clear(): void {
    this.past = [];
    this.future = [];
  }
}

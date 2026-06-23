export interface PersistenceAdapter {
  /** アダプターの一意なID */
  id: string;
  /** アダプターの表示名 */
  name: string;
  /** アダプターの説明 */
  description: string;
  
  /** 設定または接続処理（ファイル選択やOAuthなどユーザーアクションが必要な場合） */
  connect?(): Promise<void>;
  
  /** 利用可能かどうか判定（設定済み、接続済みなど） */
  isReady(): boolean;
  
  /** データの読み込み */
  load(): Promise<any | null>;
  
  /** データの保存 */
  save(data: any): Promise<void>;
}

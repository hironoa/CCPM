# 共有フォルダ共同編集の検証記録

## 自動検証

- 条件: 最大10端末、通常更新5端末、各端末100操作、seed `20260702`
- fixture: 端末別head/segment、部分包含snapshot、tombstone、空segment、破損segment
- 合格条件: 読込・重複排除・merge・snapshot選択のp95が5秒以内
- 実行: `node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON scripts/generate-sync-fixture.mjs --devices=10 --active=5 --operations=100 --seed=20260702`
- 2026-07-05現行HEAD再検証: 1,000操作、p50 3.79ms、p95 9.03ms、最大36.21ms（合格）

自動テストでは、outbox保存後と共有ログ書込後の2つのクラッシュ境界、複数タブのロックタイムアウト、空・破損segmentからの復旧も個別に確認している。

## 2クライアント実操作

- 条件: Chromeの `localhost:3002` と `127.0.0.1:3002` を別オリジンとして使用し、同じ検証用共有フォルダへ接続
- 端末分離: 異なるdeviceIdと端末別headが2組生成されることを確認
- workspace同期: 端末Bで作成したプロジェクトが端末Aの一覧へ反映
- project同期: 端末Bのタスク名更新が端末AのWBSへ反映
- 編集中保護: 端末Aで編集中は端末Bの更新を適用せず、blur後に適用
- 同一項目同時更新: 1秒以内に両端末から異なるタスク名を更新し、両候補を競合センターへ表示
- 競合解決: 端末B候補を採用後、両端末が同じ値へ収束し未解決競合が0件になることを確認
- 再読み込み: 両オリジンで共有接続を自動復元し、採用値、同期済み、未解決競合0件を維持

この試験は保存領域とdeviceIdが分離された2クライアント試験だが、ブラウザ製品としてはどちらもChromeである。

## 実環境ゲート

以下は社内NASまたはLinux共有フォルダと、独立したブラウザ製品が必要なため未実施。問題の切り分けが必要な場合は `NEXT_PUBLIC_SHARED_FOLDER_COLLABORATION=false` で従来保存へ戻せる。

- 独立したブラウザ製品間での再検証
- NAS切断、権限失効、再接続

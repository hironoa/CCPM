# 共有フォルダ共同編集の検証記録

## 自動検証

- 条件: 最大10端末、通常更新5端末、各端末100操作、seed `20260702`
- fixture: 端末別head/segment、部分包含snapshot、tombstone、空segment、破損segment
- 合格条件: 読込・重複排除・merge・snapshot選択のp95が5秒以内
- 実行: `node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON scripts/generate-sync-fixture.mjs --devices=10 --active=5 --operations=100 --seed=20260702`
- 2026-07-05現行HEAD再検証: 1,000操作、p50 3.79ms、p95 9.03ms、最大36.21ms（合格）

自動テストでは、outbox保存後と共有ログ書込後の2つのクラッシュ境界、複数タブのロックタイムアウト、空・破損segmentからの復旧も個別に確認している。

## 実環境ゲート

以下は社内NASまたはLinux共有フォルダと、独立した2ブラウザが必要なため未実施。問題の切り分けが必要な場合は `NEXT_PUBLIC_SHARED_FOLDER_COLLABORATION=false` で従来保存へ戻せる。

- 2ブラウザの別タスク・別項目・同一項目同時更新
- 編集中保護とblur後の競合表示・解決
- NAS切断、権限失効、再接続
- 保存後の双方ブラウザ再読込

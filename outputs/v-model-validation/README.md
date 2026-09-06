# Vモデル検証データ

`v-model-backup.json` は、要求定義・システム設計・ソフトウェアアーキテクチャから、コンポーネント設計、実装、単体テスト、結合・システム・受入テスト、リリースまでを表す22タスクの `ccpm-backup` です。一般的なVモデルの説明用データであり、自動車規格や安全認証への適合を示すものではありません。

同じDAGを次の3条件で収録しています。

- `v-model-ample`: 6リソース。独立した設計・実装枝を並列化しやすい条件。
- `v-model-constrained`: 2リソース。共有リソースの制約が多く、資源先行関係が増える条件。
- `v-model-serial`: 1リソース。意図的に完全直列となる対照条件。

検証結果（2026-09-06実行）は次のとおりです。

| プロジェクト | リソース | DAG最長経路 | PB (50%) | CCタスク数 |
| --- | ---: | ---: | ---: | ---: |
| ample | 6 | 160h | 80h | 12 |
| constrained | 2 | 184h | 92h | 14 |
| serial | 1 | 248h | 124h | 22 |

全タスクの期間は8、16、24時間（すべて8時間単位）、開始日はローカル時刻の2026-09-07（月）、稼働時間は1日8時間、Project Buffer設定は50%です。データは自動計画前のバックアップとして保存し、スクリプトが各プロジェクトを実際に `calculateSchedule → levelResources → calculateSchedule` に通します。

## 実行

リポジトリルートで次を実行します。

```sh
node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --experimental-strip-types outputs/v-model-validation/validate-v-model.ts
```

スクリプトは、バックアップを読み込み、論理依存と生成された `resourcePredecessors` を合わせたDAG最長経路を独立計算します。その値とクリティカルチェーンの期間、最終終了時刻を比較し、同一リソースの重複実行も検査します。TZを変えて確認する場合は、同じコマンドを `TZ=Asia/Tokyo` と `TZ=America/Los_Angeles` で実行してください。

アプリでの確認は、CCPMのバックアップ復元から `v-model-backup.json` を選び、各プロジェクトを開いて「自動計画」を実行します。CCPMモードはOFFのままでも、資源均しと保存後の再読み込みを確認できます。

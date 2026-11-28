"use client";
import { assertSchedulableDependencies } from "@/lib/scheduling/dependencies";
import React, { useMemo, useState } from "react";
import { useStore } from "@/lib/store";
import { v4 as uuidv4 } from "uuid";
import { Upload, Info } from "lucide-react";
import { Dialog } from "@/components/Dialog";
import { cn } from "@/lib/utils";
import {
  TASK_IMPORT_FIELDS,
  parseTaskImportTsv,
  type TaskImportParseResult,
} from "@/lib/taskImport";

// 列番号（0始まり）をExcelの列名（A, B, ... Z, AA）にする
const columnLetter = (index: number): string => {
  let letters = "";
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) {
    letters = String.fromCharCode(65 + ((n - 1) % 26)) + letters;
  }
  return letters;
};

export default function ImportModal({
  isOpen,
  onClose,
}: {
  isOpen: boolean;
  onClose: () => void;
}) {
  const [text, setText] = useState("");
  const [importMode, setImportMode] = useState<"replace" | "append">("replace");
  const { tasks, resources, recalculateSchedule, workingHoursPerDay } = useStore();
  const [error, setError] = useState<string | null>(null);

  // 貼り付けた内容がどの項目として読まれるかを、実行前に確認できるようにする
  const preview = useMemo<TaskImportParseResult | null>(() => {
    if (!text.trim()) return null;
    try {
      return parseTaskImportTsv(text, workingHoursPerDay);
    } catch {
      return null; // エラー内容は実行時に表示する
    }
  }, [text, workingHoursPerDay]);
  const inferredCount = preview
    ? preview.rows.filter((row) => row.parentInferred).length
    : 0;

  const handleImport = () => {
    try {
      if (!text.trim()) {
        setError("データが入力されていません。");
        return;
      }

      const { rows } = parseTaskImportTsv(text, workingHoursPerDay);
      if (rows.length === 0) {
        setError("取り込めるタスクの行がありません。");
        return;
      }

      const newTasks: any[] = [];
      const newResources: any[] = [];
      const idMap = new Map<string, string>(); // No -> UUID

      // パス1: UUIDの割り当てと担当者の抽出
      for (const row of rows) {
        if (!idMap.has(row.no)) {
          idMap.set(row.no, uuidv4());
        }

        const resourceName = row.resourceName;
        if (
          resourceName &&
          !newResources.find((r) => r.name === resourceName) &&
          !resources.find((r) => r.name === resourceName)
        ) {
          newResources.push({
            id: uuidv4(),
            name: resourceName,
            capacity: 8,
            role: "",
          });
        }
      }

      // パス2: タスクの生成
      const usedIds = new Set<string>();
      for (const row of rows) {
        let id = idMap.get(row.no)!;
        if (usedIds.has(id)) {
          id = uuidv4(); // 重複するNoがあった場合は新しいIDを割り振る
        }
        usedIds.add(id);

        const { name, duration, actualDuration, resourceName } = row;
        // 親は「親No」列の指定、無ければNoの階層（1.1 → 1）から決まる
        const parentId = row.parentNo ? idMap.get(row.parentNo) : undefined;
        // 先行タスク（既存のタスクのNoであればそれを検索、なければ今回割り当てたUUID）
        const predecessors = row.predecessorNos
          .map((pn, index) => {
            // 既存タスクは入力そのままの文字列で探す（Noの正規化で名前が変わるため）
            const label = row.predecessorLabels[index];
            return (
              idMap.get(pn) ||
              (importMode === "append" &&
                tasks.find((t) => t.id === label || t.name === label)?.id) ||
              null
            );
          })
          .filter(Boolean) as string[];

        const resId = resourceName
          ? newResources.find((r) => r.name === resourceName)?.id ||
            resources.find((r) => r.name === resourceName)?.id
          : undefined;

        newTasks.push({
          id,
          name,
          duration,
          type: "regular",
          status:
            actualDuration >= duration
              ? "done"
              : actualDuration > 0
                ? "in_progress"
                : "todo",
          progress:
            duration > 0
              ? Math.min(100, Math.round((actualDuration / duration) * 100))
              : 0,
          actualDuration,
          remainingDuration: Math.max(0, duration - actualDuration),
          parentId,
          predecessors,
          resourceId: resId,
        });
      }

      // 取り込んだ階層がWBSですぐ見えるよう、子を持つタスクは展開しておく
      const parentIds = new Set(newTasks.map((t) => t.parentId).filter(Boolean));
      newTasks.forEach((t) => {
        if (parentIds.has(t.id)) t.isExpanded = true;
      });

      assertSchedulableDependencies(importMode === "replace" ? newTasks : [...tasks, ...newTasks]);

      // Storeへの反映
      if (importMode === "replace") {
        useStore.setState((state) => ({
          tasks: newTasks,
          // 既存リソースは消さない。newResources は「まだ存在しない担当者」だけなので、
          // これで置き換えると担当者名が全て既存だったときにリソースが全消去され、
          // タスクの resourceId が宙に浮く。既存リソースは capacity・productivity・
          // globalUserId を持つため、名前しか持たないTSVから作り直すこともできない。
          resources: [...resources, ...newResources],
          dailyLogs: [],
          taskStatusLogs: [],
          feverHistory: [],
          ganttSettings: {
            ...state.ganttSettings,
            collapsedTasks: [],
            selectedResources: [],
          }
        }));
      } else {
        useStore.setState((state) => ({
          tasks: [...state.tasks, ...newTasks],
          resources: [...state.resources, ...newResources],
        }));
      }

      recalculateSchedule(useStore.getState().projectStartDate);
      useStore.getState().saveData();

      onClose();
      setText("");
      setError(null);
    } catch (e: any) {
      setError(
        e.message ||
          "パースに失敗しました。TSV（タブ区切り）形式であることを確認してください。",
      );
    }
  };

  return (
    <Dialog
      isOpen={isOpen}
      onClose={onClose}
      title="Excel等から一括インポート"
      icon={<Upload className="w-5 h-5 text-blue-600" />}
      width="xl"
      scrollable
    >
      <div className="space-y-6">
          {error && (
            <div className="p-3 bg-red-50 text-red-700 text-sm rounded-lg border border-red-200 flex items-center gap-2">
              <Info className="w-4 h-4 shrink-0" />
              {error}
            </div>
          )}

          <div className="bg-blue-50/50 border border-blue-100 rounded-xl p-4 text-sm text-slate-700 leading-relaxed">
            <p className="mb-2">
              Excelやスプレッドシートのセル範囲をコピーして、そのまま下のテキストエリアに貼り付け（Ctrl+V）してください。
            </p>
            <div className="font-mono text-xs bg-white border border-slate-200 p-3 rounded-lg overflow-x-auto whitespace-pre">
              <span className="text-slate-500 font-bold">
                No{"\t"}タスク名{"\t"}予定(h){"\t"}実績(h){"\t"}親No{"\t"}先行No
                {"\t"}担当者
              </span>
              {"\n"}1{"\t"}要件定義フェーズ{"\t"}40{"\t"}0{"\t"}
              {"\t"}
              {"\t"}
              {"\n"}2{"\t"}API仕様書作成{"\t"}16{"\t"}16{"\t"}1{"\t"}
              {"\t"}Alice
              {"\n"}3{"\t"}DB設計{"\t"}24{"\t"}8{"\t"}1{"\t"}2{"\t"}Bob
            </div>
            <ul className="list-disc list-inside mt-3 space-y-1 text-slate-600">
              <li>
                <strong className="text-slate-800">項目との紐づけ</strong>:
                1行目が見出しなら、列の並び順に関係なく見出しの名前で対応づけます（WBSの列名「見積(h)」「先行タスク」「担当」も可）。見出しが無ければ、上の例と同じ並び順で読み取ります。
              </li>
              <li>
                <strong className="text-slate-800">自動ネスト</strong>:
                「No」を <code>1</code>, <code>1.1</code>, <code>1.1.1</code>{" "}
                のようにドット区切りにすると、「親No」が空でも自動的に階層になります（<code>1.1.1</code>{" "}
                は <code>1.1</code> の子）。「親No」を入力した行はそちらを優先します。
              </li>
              <li>
                <strong className="text-slate-800">複数リンク</strong>:
                「先行No」にカンマ区切り（例: <code>1, 2</code>
                ）で入力すると複数タスクを連結できます。
              </li>
              <li>
                Excelで <code>1.10</code> が <code>1.1</code>{" "}
                に変わらないよう、「No」列は書式を「文字列」にしてください。
              </li>
            </ul>
          </div>

          <div className="flex flex-col gap-2">
            <label className="text-sm font-semibold text-slate-800 flex items-center gap-2">
              データ貼付エリア
              <span className="text-xs font-normal text-slate-500">
                （TSV形式）
              </span>
            </label>
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="ここにコピーしたデータを貼り付けてください"
              className="w-full h-48 p-3 text-sm font-mono border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none resize-y"
            />
            {preview && (
              <div className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-2">
                <p>
                  <strong className="text-slate-800">読み取り結果</strong>:{" "}
                  {preview.rows.length}件のタスク
                  {inferredCount > 0 &&
                    `（うち${inferredCount}件はNoから親を自動設定）`}
                  ・
                  {preview.mappedByHeader
                    ? "見出しの名前で対応づけ"
                    : "列の並び順で対応づけ"}
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {TASK_IMPORT_FIELDS.map(({ field, label }) => {
                    const index = preview.columns[field];
                    const header =
                      index !== undefined && preview.mappedByHeader
                        ? preview.headerCells[index]
                        : undefined;
                    return (
                      <span
                        key={field}
                        className={cn(
                          "px-2 py-0.5 rounded border",
                          index === undefined
                            ? "bg-amber-50 border-amber-200 text-amber-700"
                            : "bg-white border-slate-200",
                        )}
                      >
                        {label} ←{" "}
                        {index === undefined
                          ? "列なし"
                          : `${columnLetter(index)}列${header ? `「${header}」` : ""}`}
                      </span>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          <div className="flex items-center gap-6">
            <label className="flex items-center gap-2 text-sm cursor-pointer group">
              <input
                type="radio"
                name="importMode"
                value="replace"
                checked={importMode === "replace"}
                onChange={() => setImportMode("replace")}
                className="w-4 h-4 text-blue-600 border-slate-300 focus:ring-blue-500"
              />
              <span className="text-slate-700 group-hover:text-slate-900">
                既存データを全て上書き（リセット）
              </span>
            </label>
            <label className="flex items-center gap-2 text-sm cursor-pointer group">
              <input
                type="radio"
                name="importMode"
                value="append"
                checked={importMode === "append"}
                onChange={() => setImportMode("append")}
                className="w-4 h-4 text-blue-600 border-slate-300 focus:ring-blue-500"
              />
              <span className="text-slate-700 group-hover:text-slate-900">
                現在のデータに追加（追記）
              </span>
            </label>
          </div>
      </div>

      <div className="p-4 border-t border-slate-100 bg-slate-50/80 flex justify-end gap-3 rounded-b-2xl">
        <button
          onClick={onClose}
          className="px-4 py-2 text-sm font-medium text-slate-600 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors"
        >
          キャンセル
        </button>
        <button
          onClick={handleImport}
          className="px-5 py-2 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 shadow-sm shadow-blue-500/20 transition-all active:scale-95 flex items-center gap-2"
        >
          <Upload className="w-4 h-4" />
          インポート実行
        </button>
      </div>
    </Dialog>
  );
}

"use client";
import React, { useMemo, useRef, useState } from "react";
import { useStore } from "@/lib/store";
import { normalizeAssigneeName } from "@/lib/assigneeInput";
import { Upload, Info } from "lucide-react";
import { Dialog } from "@/components/Dialog";
import { cn } from "@/lib/utils";
import {
  TASK_IMPORT_FIELDS,
  parseTaskImportTsv,
  type TaskImportField,
  type TaskImportOptions,
} from "@/lib/taskImport";

export default function ImportModal({ isOpen, initialText = "", onClose }: {
  isOpen: boolean;
  initialText?: string;
  onClose: () => void;
}) {
  const [text, setText] = useState(initialText);
  const [options, setOptions] = useState<TaskImportOptions>({});
  const [importMode, setImportMode] = useState<"replace" | "append">("append");
  const { tasks, resources, dailyLogs, workingHoursPerDay, projectStartDate } = useStore();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const importing = useRef(false);
  const knownResourceNames = useMemo(() => resources.map((resource) => resource.name), [resources]);
  const parsed = useMemo(() => {
    try {
      return { preview: parseTaskImportTsv(text, workingHoursPerDay, { ...options, knownResourceNames, baseDate: projectStartDate }), error: null };
    } catch (error: unknown) {
      return { preview: null, error: error instanceof Error ? error.message : "読み取りに失敗しました。" };
    }
  }, [text, options, workingHoursPerDay, knownResourceNames, projectStartDate]);
  const preview = parsed.preview;
  const lines = text.split(/\r?\n/).filter((line) => line.trim() !== "");
  const cells = lines.map((line) => line.split("\t"));
  const width = Math.max(0, ...cells.map((row) => row.length));
  const dataCells = preview?.hasHeader ? cells.slice(1) : cells;
  const parents = new Set(preview?.rows.map((row) => row.parentNo).filter(Boolean));
  const newNames = [...new Map((preview?.rows ?? [])
    .filter((row) => row.resourceName && !resources.some((resource) => normalizeAssigneeName(resource.name) === normalizeAssigneeName(row.resourceName)))
    .map((row) => [normalizeAssigneeName(row.resourceName), row.resourceName])).values()];
  const noName = preview?.columns.name === undefined;
  // 読み取れなかったセルを「行:列」で引く。
  const unreadableCells = new Map<string, string>();
  if (preview) {
    for (const issue of preview.durationIssues) {
      if (issue.kind === "unreadable") unreadableCells.set(`${issue.rowIndex}:${preview.columns.duration}`, "読み取れないため8時間にします");
    }
    for (const issue of preview.valueIssues) {
      unreadableCells.set(`${issue.rowIndex}:${preview.columns[issue.field]}`, "読み取れないため取り込みません");
    }
  }
  const parentRowsWithValues = (preview?.rows ?? []).filter((row) => parents.has(row.no)
    && (row.startDate !== undefined || row.endDate !== undefined || row.remainingDuration !== undefined
      || row.actualStartDate !== undefined || row.actualEndDate !== undefined)).length;
  const actualDateRows = (preview?.rows ?? []).filter((row) => row.actualStartDate || row.actualEndDate);
  const ignoredActualEnds = actualDateRows.filter((row) => !parents.has(row.no) && row.actualEndDate
    && !(row.remainingDuration !== undefined ? row.remainingDuration === 0
      : row.quantityTotal === undefined && row.actualDuration >= row.duration)).length;

  const changeColumn = (index: number, field: TaskImportField | "") => {
    // 全項目を固定し、後から選んだ列だけが同じ項目を担当する。
    const columns = Object.fromEntries(TASK_IMPORT_FIELDS.map(({ field: key }) => {
      const current = preview?.columns[key];
      return [key, key === field ? index : current === index ? null : current ?? null];
    })) as NonNullable<TaskImportOptions["columns"]>;
    setOptions((previous) => ({ ...previous, columns }));
    setError(null);
  };

  const handleImport = async () => {
    if (importing.current) return;
    if (!text.trim() || !preview?.rows.length || noName) {
      setError(parsed.error ?? (noName ? "タスク名の列を選んでください。" : "取り込めるタスクの行がありません。"));
      return;
    }
    importing.current = true;
    setBusy(true);
    setError(null);
    try {
      await useStore.getState().importTaskRows(preview.rows, tasks.length ? importMode : "append", preview.durationIssues);
      onClose();
    } catch (error: unknown) {
      setError(error instanceof Error ? error.message : "取り込みに失敗しました。");
    } finally {
      importing.current = false;
      setBusy(false);
    }
  };

  return (
    <Dialog isOpen={isOpen} onClose={() => { if (!importing.current) onClose(); }} title="一覧を貼り付けて取り込む"
      icon={<Upload className="w-5 h-5 text-blue-600" />} width="xl" scrollable>
      <div className="space-y-4">
        {(error || parsed.error) && <div role="alert" className="p-3 bg-red-50 text-red-700 text-sm rounded-lg border border-red-200 flex items-center gap-2">
          <Info className="w-4 h-4 shrink-0" />{error || parsed.error}
        </div>}
        <p className="text-sm text-slate-700">Excel の表でも、メモの箇条書きでも構いません。貼ったあとで列を確かめられます。</p>
        <label className="block text-sm font-semibold text-slate-800">
          データ貼付エリア
          <textarea value={text} disabled={busy} onChange={(event) => { setText(event.target.value); setOptions({}); setError(null); }}
            placeholder="ここにコピーしたデータを貼り付けてください"
            className="mt-2 w-full h-48 p-3 text-sm font-mono font-normal border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none resize-y" />
        </label>
        <details className="text-sm text-slate-600 bg-blue-50/50 border border-blue-100 rounded-lg p-3">
          <summary className="cursor-pointer">取り込みの使い方・列の見本</summary>
          <pre className="mt-2 text-xs overflow-x-auto">{"No\tタスク名\t予定(h)\t実績(h)\t親No\t先行No\t担当者\t実績開始日\t実績終了日\n1\t設計\t16\t0\t\t\t佐藤\t\t\n1.1\t画面設計\t8\t8\t\t\t佐藤\t2026/12/1\t2026/12/2"}</pre>
          <ul className="list-disc list-inside mt-2 space-y-1">
            <li>見出しの名前、またはセルの内容から列を推測します。列の選択で修正できます。</li>
            <li>量は「60件」「60 テスト項目」などで入力できます。見出し（量・件数・数量・規模）か列の選択で指定してください。</li>
            <li>従来の列順の入力も使えます。予定には 2d・0.5人日・4h などを入力できます。</li>
            <li>開始日・終了日は 2026/12/1、2026-12-01、2026年12月1日、12/1 などで入力できます。残りは見出し（残・残工数・残り時間）か列の選択で指定してください。</li>
            <li>実績開始日・実績終了日は予定とは別の日付です。同じ日付の書き方で指定できます。実績終了日は完了した作業だけに取り込みます。</li>
            <li>親No が空なら No の階層（1.1 → 1）、No が無いなら先頭の空白で親子関係を補います。</li>
            <li>先行No はカンマで区切れます。Excel で 1.10 が変わらないよう No 列は文字列にしてください。</li>
          </ul>
        </details>
        {text.trim() && <div className="space-y-3">
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input type="checkbox" disabled={busy} checked={options.hasHeader ?? preview?.hasHeader ?? false}
              onChange={(event) => setOptions((previous) => ({ ...previous, hasHeader: event.target.checked }))} />1行目は見出し
          </label>
          <p className="text-xs text-slate-600">{preview?.inferred ? "列の意味を内容から推測しました。" : preview?.mappedByHeader ? "見出しの名前で列を対応づけました。" : "従来の列順で読み取りました。"} 各列の選択を確かめてください。</p>
          <div className="overflow-x-auto border border-slate-200 rounded-lg">
            <table className="w-full text-xs text-left">
              <thead><tr>{Array.from({ length: width }, (_, index) => <th key={index} className="p-2 bg-slate-50 border-b border-slate-200">
                <select aria-label={`${index + 1}列目の意味`} disabled={busy}
                  value={TASK_IMPORT_FIELDS.find(({ field }) => preview?.columns[field] === index)?.field ?? ""}
                  onChange={(event) => changeColumn(index, event.target.value as TaskImportField | "")}
                  className="w-full min-w-28 border border-slate-300 rounded p-1 bg-white font-normal">
                  <option value="">使わない</option>
                  {TASK_IMPORT_FIELDS.map(({ field, label }) => <option key={field} value={field}>{label}</option>)}
                </select>
                {preview?.hasHeader && <div className="mt-1 font-normal text-slate-500">{cells[0]?.[index]}</div>}
              </th>)}</tr></thead>
              <tbody>{dataCells.slice(0, 8).map((row, rowIndex) => <tr key={rowIndex}>
                {Array.from({ length: width }, (_, index) => <td key={index}
                  title={unreadableCells.get(`${rowIndex}:${index}`)}
                  className={cn("p-2 border-b border-slate-100 whitespace-pre-wrap", unreadableCells.has(`${rowIndex}:${index}`) && "text-amber-700 bg-amber-50 font-semibold")}>
                  {row[index] || "　"}
                </td>)}
              </tr>)}</tbody>
            </table>
          </div>
          {noName && <p role="alert" className="text-sm text-amber-700">タスク名の列を選んでください。選ぶまで取り込めません。</p>}
          {preview && <div className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-2">
            <p>作業 {preview.rows.length}件（うち親・見出し {preview.rows.filter((row) => parents.has(row.no)).length}件）</p>
            <p>時間が読めた {preview.rows.length - preview.durationIssues.length}件</p>
            <p className="text-amber-700">読み取れず 8 時間とした {preview.durationIssues.filter((issue) => issue.kind === "unreadable").length}件 ／ 時間が空欄で 8 時間とした {preview.durationIssues.filter((issue) => issue.kind === "missing").length}件</p>
            {(preview.columns.startDate !== undefined || preview.columns.endDate !== undefined || preview.columns.remainingDuration !== undefined) && <p>
              開始日 {preview.rows.filter((row) => row.startDate).length}件 ／ 終了日 {preview.rows.filter((row) => row.endDate).length}件 ／ 残り {preview.rows.filter((row) => row.remainingDuration !== undefined).length}件 を読み取りました
            </p>}
            {(preview.columns.actualStartDate !== undefined || preview.columns.actualEndDate !== undefined) && <p>
              実績開始日 {preview.rows.filter((row) => row.actualStartDate).length}件 ／ 実績終了日 {preview.rows.filter((row) => row.actualEndDate).length}件 を読み取りました
            </p>}
            {actualDateRows.length > 0 && <p>実績開始日から実績終了日（進行中の作業は取り込む日）までの営業日に、実績(h)を均等に割り振ってタイムシートへ記録します。実績開始日が空欄なら実績終了日を開始として使います。</p>}
            {ignoredActualEnds > 0 && <p className="text-amber-700">未完了のため実績終了日を取り込まない作業: {ignoredActualEnds}件</p>}
            {preview.valueIssues.length > 0 && <p className="text-amber-700">日付・残りを読み取れず取り込まない {preview.valueIssues.length}件（色の付いたセル）</p>}
            {parentRowsWithValues > 0 && <p className="text-amber-700">親・見出しの行の日付と残りは取り込みません（子の作業から決まります）: {parentRowsWithValues}件</p>}
            <p>担当のある作業 {preview.rows.filter((row) => row.resourceName).length}件</p>
            <p>新しく追加される担当者: {newNames.join("、") || "なし"}</p>
            <p>親子関係を自動設定: {preview.rows.filter((row) => row.parentInferred).length}件</p>
          </div>}
        </div>}
        {tasks.length > 0 && <div className="space-y-2">
          <div className="flex flex-wrap gap-4 text-sm text-slate-700">
            <label className="flex items-center gap-2"><input type="radio" name="importMode" checked={importMode === "append"} disabled={busy} onChange={() => setImportMode("append")} />現在のデータに追加</label>
            <label className="flex items-center gap-2"><input type="radio" name="importMode" checked={importMode === "replace"} disabled={busy} onChange={() => setImportMode("replace")} />既存データを全て上書き</label>
          </div>
          {importMode === "replace" && <p role="alert" className="text-sm text-amber-700 bg-amber-50 p-3 rounded-lg">現在のタスク{tasks.length}件、実績{dailyLogs.length}件が置き換わります</p>}
        </div>}
      </div>
      <div className="mt-4 p-4 border-t border-slate-100 bg-slate-50/80 flex justify-end gap-3 rounded-b-2xl">
        <button disabled={busy} onClick={onClose} className="px-4 py-2 text-sm text-slate-600 bg-white border border-slate-300 rounded-lg">キャンセル</button>
        <button disabled={busy || !preview?.rows.length || noName} onClick={handleImport}
          className="px-5 py-2 text-sm text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-2">
          <Upload className="w-4 h-4" />{busy ? "担当者を登録しています…" : "取り込む"}
        </button>
      </div>
    </Dialog>
  );
}

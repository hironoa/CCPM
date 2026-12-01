import { parseQuantityInput } from "./quantityProgress.ts";
/**
 * 貼り付けたTSV（Excelのセル範囲など）をタスク取り込み用の行へ変換する。
 * 画面とテストの両方から使うため、ストアやReactには依存させない。
 */

import { parseDurationInput } from "./durationInput.ts";

export type TaskImportField =
  | "no"
  | "name"
  | "duration"
  | "actualDuration"
  | "parentNo"
  | "predecessorNos"
  | "resourceName"
  | "quantity"
  | "startDate"
  | "endDate"
  | "remainingDuration"
  | "actualStartDate"
  | "actualEndDate";

/**
 * 取り込める項目。並び順は、見出し行が無いときの列の順番でもある。
 * aliases は見出しとして受け付ける別名で、WBS画面の列名（見積(h)・先行タスク・担当）も含む。
 * 比較は normalizeHeader 後の文字列で行うため、単位の括弧・空白・大文字小文字・全角半角は区別しない。
 */
export const TASK_IMPORT_FIELDS: ReadonlyArray<{
  field: TaskImportField;
  label: string;
  aliases: readonly string[];
}> = [
  {
    field: "no",
    label: "No",
    aliases: ["no", "№", "#", "番号", "wbs", "wbsno", "wbs番号", "wbsコード", "id"],
  },
  {
    field: "name",
    label: "タスク名",
    aliases: ["タスク名", "タスク", "名称", "作業名", "項目", "項目名", "name", "task"],
  },
  {
    field: "duration",
    label: "予定(h)",
    aliases: ["予定", "予定工数", "見積", "見積り", "見積もり", "見積工数", "工数"],
  },
  {
    field: "actualDuration",
    label: "実績(h)",
    aliases: ["実績", "実績工数"],
  },
  {
    field: "parentNo",
    label: "親No",
    aliases: ["親no", "親", "親番号", "親タスク", "parent"],
  },
  {
    field: "predecessorNos",
    label: "先行No",
    aliases: ["先行no", "先行", "先行番号", "先行タスク", "predecessors"],
  },
  {
    field: "resourceName",
    label: "担当者",
    aliases: ["担当者", "担当", "リソース", "assignee"],
  },
  { field: "quantity", label: "量", aliases: ["量", "件数", "数量", "規模"] },
  {
    field: "startDate",
    label: "開始日",
    aliases: ["開始日", "開始", "開始予定", "開始予定日", "着手日", "着手予定日", "start", "startdate"],
  },
  {
    field: "endDate",
    label: "終了日",
    aliases: ["終了日", "終了", "終了予定", "終了予定日", "完了日", "完了予定日", "期限", "期日", "納期", "end", "enddate", "finish", "finishdate", "due", "duedate"],
  },
  {
    field: "remainingDuration",
    label: "残(h)",
    aliases: ["残", "残り", "残工数", "残り工数", "残時間", "残り時間", "残作業", "残作業時間", "remaining"],
  },
  {
    field: "actualStartDate",
    label: "実績開始日",
    aliases: ["実績開始日", "実績開始", "実績着手日", "実績着手", "actualstart", "actualstartdate"],
  },
  {
    field: "actualEndDate",
    label: "実績終了日",
    aliases: ["実績終了日", "実績終了", "実績完了日", "実績完了", "actualend", "actualenddate", "actualfinish", "actualfinishdate"],
  },
];

export interface TaskImportRow {
  quantityTotal?: number;
  quantityUnit?: string;
  no: string;
  name: string;
  duration: number;
  actualDuration: number;
  /** 親のNo。「親No」列の指定を優先し、空ならNoの階層から補う。 */
  parentNo?: string;
  /** parentNo を No の階層または字下げから補ったとき true。 */
  parentInferred: boolean;
  predecessorNos: string[];
  /** predecessorNos と同じ並びの入力そのままの文字列。既存タスク名との照合に使う。 */
  predecessorLabels: string[];
  resourceName: string;
  /** 手動の開始日・終了日（その日を含む）。ローカル日付の YYYY-MM-DD。 */
  startDate?: string;
  endDate?: string;
  actualStartDate?: string;
  actualEndDate?: string;
  /** 残工数（時間）。列が無い・空欄・読み取れない行は undefined で、予定と実績から求める。 */
  remainingDuration?: number;
}

export interface TaskImportParseResult {
  inferred: boolean;
  hasHeader: boolean;
  /** 見出しの項目名で列を対応づけたとき true。false は内容の推測または従来の列順。 */
  mappedByHeader: boolean;
  /** 見出し行のセル。見出しが無ければ空配列。 */
  headerCells: string[];
  /** 各項目を読み取る列（0始まり）。対応する列が無い項目は undefined。 */
  columns: Record<TaskImportField, number | undefined>;
  rows: TaskImportRow[];
  /** 工数を8時間で補った行。rowIndex は rows の添字。 */
  durationIssues: Array<{ rowIndex: number; kind: "unreadable" | "missing"; raw: string }>;
  /** 値を読み取れず、取り込まなかった開始日・終了日・残工数のセル。rowIndex は rows の添字。 */
  valueIssues: Array<{ rowIndex: number; field: "startDate" | "endDate" | "remainingDuration" | "actualStartDate" | "actualEndDate"; raw: string }>;
}

const normalizeHeader = (value: string): string =>
  value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/\(.*?\)|\[.*?\]/g, "")
    .replace(/[\s._:]/g, "");

/** No は全角・前後の空白・末尾のドット（「1.」）の違いを吸収して突き合わせる。 */
export const normalizeTaskNo = (value: string): string =>
  value.normalize("NFKC").trim().replace(/\.+$/, "");

const toDateText = (year: number, month: number, day: number): string | null => {
  const date = new Date(year, month - 1, day);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day
    ? `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`
    : null;
};

/**
 * 日付のセルを YYYY-MM-DD にそろえる。2026/12/1、2026-12-01、2026.12.1、2026年12月1日と、
 * 末尾の時刻・曜日（「2026/12/1 0:00」「12/1(火)」）を受け付ける。
 * 年の無い書き方（12/1、12月1日）は baseDate があるときだけ読み、baseDate に最も近い年を当てる。
 */
export const parseImportDate = (text: string, baseDate?: Date): string | null => {
  const value = text
    .normalize("NFKC")
    .trim()
    .replace(/[ T]\d{1,2}:\d{2}(?::\d{2}(?:\.\d+)?)?$/, "")
    .replace(/\s*\([月火水木金土日]\)$/, "")
    .trim();
  const full = /^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})日?$/.exec(value);
  if (full) return toDateText(Number(full[1]), Number(full[2]), Number(full[3]));
  const short = /^(\d{1,2})[/月](\d{1,2})日?$/.exec(value);
  if (!short || !baseDate) return null;
  const month = Number(short[1]);
  const day = Number(short[2]);
  const candidates = [-1, 0, 1]
    .map((offset) => baseDate.getFullYear() + offset)
    .filter((year) => toDateText(year, month, day) !== null)
    .sort((a, b) =>
      Math.abs(new Date(a, month - 1, day).getTime() - baseDate.getTime())
      - Math.abs(new Date(b, month - 1, day).getTime() - baseDate.getTime()));
  return candidates.length ? toDateText(candidates[0], month, day) : null;
};

const findFieldByHeader = (cell: string): TaskImportField | undefined => {
  const normalized = normalizeHeader(cell);
  if (!normalized) return undefined;
  return TASK_IMPORT_FIELDS.find(({ aliases }) => aliases.includes(normalized))
    ?.field;
};

/**
 * 「1.2.3」の親を「1.2」とみなす。「1.2」の行が無ければ「1」まで遡る。
 * ドット区切りでないNo（「3」「A-1」など）は階層を持たないものとして扱う。
 */
export const inferParentNo = (
  no: string,
  knownNos: ReadonlySet<string>,
): string | undefined => {
  const segments = no.split(".");
  if (segments.length < 2 || segments.some((segment) => segment === "")) {
    return undefined;
  }
  for (let depth = segments.length - 1; depth >= 1; depth--) {
    const candidate = segments.slice(0, depth).join(".");
    if (knownNos.has(candidate)) return candidate;
  }
  return undefined;
};

const assertAcyclicParents = (rows: TaskImportRow[]): void => {
  const parentByNo = new Map<string, string | undefined>();
  rows.forEach((row) => {
    if (!parentByNo.has(row.no)) parentByNo.set(row.no, row.parentNo);
  });
  for (const start of parentByNo.keys()) {
    const path = [start];
    let current = parentByNo.get(start);
    while (current !== undefined && parentByNo.has(current)) {
      if (path.includes(current)) {
        throw new Error(
          `親子関係が循環しています: ${[...path.slice(path.indexOf(current)), current].join(" → ")}`,
        );
      }
      path.push(current);
      current = parentByNo.get(current);
    }
  }
};

export interface TaskImportOptions {
  columns?: Partial<Record<TaskImportField, number | null>>;
  hasHeader?: boolean;
  knownResourceNames?: string[];
  /** 年の無い日付（12/1 など）に年を当てる基準。通常はプロジェクト開始日。 */
  baseDate?: Date;
}

export const parseTaskImportTsv = (text: string, hoursPerDay = 8, options: TaskImportOptions = {}): TaskImportParseResult => {
  const lines = text.split(/\r?\n/).filter((line) => line.trim() !== "");
  const splitCells = (line: string) =>
    line.split("\t");

  const columns = Object.fromEntries(
    TASK_IMPORT_FIELDS.map(({ field }) => [field, undefined]),
  ) as Record<TaskImportField, number | undefined>;

  const firstCells = lines.length > 0 ? splitCells(lines[0]).map((cell) => cell.trim()) : [];
  // 見出し行に数値のセルは無い。Noや工数を持つデータ行を見出しと取り違えないための条件。
  const canBeHeader =
    firstCells.length > 0 &&
    !firstCells.some((cell) => cell !== "" && !Number.isNaN(Number(cell)));
  const headerMatches: Array<[TaskImportField, number]> = [];
  if (canBeHeader) {
    firstCells.forEach((cell, index) => {
      const field = findFieldByHeader(cell);
      if (field && !headerMatches.some(([matched]) => matched === field)) {
        headerMatches.push([field, index]);
      }
    });
  }
  // タスク名が「見積」「タスク」などの別名と同じデータ行を見出しにしないよう、2項目以上の一致を求める。
  const mappedByHeader = options.hasHeader !== false && headerMatches.length >= 2;
  // 別名に一致しなくても「No」「タスク名」を含む行は従来どおり見出しとして読み飛ばす。
  const hasHeader = options.hasHeader ?? (
    mappedByHeader ||
    (canBeHeader &&
      (lines[0].includes("No") || lines[0].includes("タスク名"))));

  const dataLines = hasHeader ? lines.slice(1) : lines;
  const cellsByRow = dataLines.map(splitCells);
  const width = Math.max(0, ...cellsByRow.map((cells) => cells.length), firstCells.length);
  const values = (index: number) => cellsByRow.map((cells) => (cells[index] ?? "").trim()).filter(Boolean);
  const mostly = (items: string[], predicate: (value: string) => boolean) =>
    items.length > 0 && items.filter(predicate).length / items.length > 0.5;
  const isNo = (value: string) => /^\d+(?:\.\d+)*\.?$/.test(value.normalize("NFKC"));
  const noColumn = (index: number) => {
    const items = values(index);
    return mostly(items, isNo) && new Set(items.map(normalizeTaskNo)).size === items.length;
  };
  const isDate = (value: string) => parseImportDate(value, options.baseDate) !== null;
  const isTime = (value: string) => parseDurationInput(value, hoursPerDay) !== null;
  // 従来の列順と整合する短い行・空セルも維持する。担当者が4列目の自由形式は除く。
  const isNumeric = (value: string) => !Number.isNaN(Number(value));
  const legacy = width === 7 || (width > 1 && width < 7 && mostly(values(0), isNo)
    && values(1).some((value) => !isNo(value) && !isTime(value))
    && values(2).every((value) => isTime(value) || isNumeric(value))
    && values(3).every(isNumeric)
    && values(4).every(isNo)); // 先行Noは名前・ID・複数指定も許すため制限しない。
  let inferred = false;
  if (mappedByHeader) {
    headerMatches.forEach(([field, index]) => { columns[field] = index; });
  } else if (legacy) {
    TASK_IMPORT_FIELDS.slice(0, 7).forEach(({ field }, index) => { columns[field] = index; });
  } else {
    inferred = true;
    const available = Array.from({ length: width }, (_, index) => index);
    const take = (field: TaskImportField, index: number | undefined) => {
      if (index === undefined) return;
      columns[field] = index;
      available.splice(available.indexOf(index), 1);
    };
    if (width === 1) take("name", 0);
    else {
      // 日付の列はNo（2026.12.1）やタスク名と取り違えないよう先に確保する。1つ目を開始日、2つ目を終了日とする。
      const dateColumns = available.filter((index) => mostly(values(index), isDate));
      take("startDate", dateColumns[0]);
      take("endDate", dateColumns[1]);
      take("no", available.find(noColumn));
      take("duration", available.find((index) => mostly(values(index), isTime)));
      const known = new Set((options.knownResourceNames ?? []).map((name) => name.normalize("NFKC").trim().toLowerCase()));
      take("resourceName", available.find((index) => values(index).some((value) => known.has(value.normalize("NFKC").toLowerCase()))));
      const average = (index: number) => {
        const items = values(index);
        return items.reduce((sum, value) => sum + value.length, 0) / (items.length || 1);
      };
      // タスク名候補を先に確保し、同じ短い作業名を担当者と誤認しない。
      take("name", [...available].sort((a, b) => average(b) - average(a))[0]);
      if (columns.resourceName === undefined) {
        take("resourceName", available.find((index) => {
          const items = values(index);
          return items.length > 0 && items.every((value) => value.length <= 12 && !isNo(value) && !isTime(value))
            && (items.length === 1 || new Set(items).size < items.length);
        }));
      }
    }
  }
  for (const { field } of TASK_IMPORT_FIELDS) {
    const index = options.columns?.[field];
    if (index !== undefined) columns[field] = index === null ? undefined : index;
  }

  const read = (cells: string[], field: TaskImportField): string => {
    const index = columns[field];
    return index === undefined ? "" : (cells[index] ?? "").trim();
  };

  const nos = cellsByRow.map(
    (cells, i) => normalizeTaskNo(read(cells, "no")) || `row-${i}`,
  );
  const knownNos = new Set(nos);

  const useIndent = cellsByRow.every((cells) => !read(cells, "no"));
  const indentStack: { width: number; no: string }[] = [];
  const durationIssues: TaskImportParseResult["durationIssues"] = [];
  const valueIssues: TaskImportParseResult["valueIssues"] = [];
  const rows = cellsByRow.map((cells, i): TaskImportRow => {
    const no = nos[i];
    const quantity: Pick<TaskImportRow, "quantityTotal" | "quantityUnit"> | null = parseQuantityInput(read(cells, "quantity"));
    if (quantity === null) throw new Error(`量を読み取れませんでした（${i + 1}行目）`);
    const predecessorLabels = read(cells, "predecessorNos")
      .split(/[,、，]/)
      .map((label) => label.trim())
      .filter((label) => normalizeTaskNo(label) !== "");
    const explicitParentNo = normalizeTaskNo(read(cells, "parentNo"));
    const indentWidth = ((cells[columns.name ?? -1] ?? "").match(/^[ \u3000]*/) ?? [""])[0].length;
    while (indentStack.length && indentStack[indentStack.length - 1].width >= indentWidth) indentStack.pop();
    const indentParent = useIndent ? indentStack.at(-1)?.no : undefined;
    indentStack.push({ width: indentWidth, no });
    const inferredParentNo = explicitParentNo
      ? undefined
      : useIndent ? indentParent : inferParentNo(no, knownNos);

    const durationText = read(cells, "duration");
    const duration = parseDurationInput(durationText, hoursPerDay);
    const optional: Pick<TaskImportRow, "startDate" | "endDate" | "remainingDuration" | "actualStartDate" | "actualEndDate"> = {};
    for (const field of ["startDate", "endDate", "actualStartDate", "actualEndDate"] as const) {
      const raw = read(cells, field);
      if (!raw) continue;
      const date = parseImportDate(raw, options.baseDate);
      if (date) optional[field] = date;
      else valueIssues.push({ rowIndex: i, field, raw });
    }
    if (optional.actualStartDate && optional.actualEndDate && optional.actualStartDate > optional.actualEndDate) {
      for (const field of ["actualStartDate", "actualEndDate"] as const) {
        valueIssues.push({ rowIndex: i, field, raw: read(cells, field) });
        delete optional[field];
      }
    }
    const remainingText = read(cells, "remainingDuration");
    if (remainingText) {
      const remaining = parseDurationInput(remainingText, hoursPerDay, { allowZero: true });
      if (remaining !== null) optional.remainingDuration = remaining;
      else valueIssues.push({ rowIndex: i, field: "remainingDuration", raw: remainingText });
    }
    const row: TaskImportRow = {
      ...(quantity.quantityTotal !== undefined ? quantity : {}),
      no,
      name: read(cells, "name") || `名称未設定タスク ${i + 1}`,
      duration: duration ?? 8, // デフォルト8時間（1日）
      actualDuration: parseFloat(read(cells, "actualDuration")) || 0,
      parentNo: explicitParentNo || inferredParentNo,
      parentInferred: inferredParentNo !== undefined,
      predecessorNos: predecessorLabels.map(normalizeTaskNo),
      predecessorLabels,
      resourceName: read(cells, "resourceName"),
      ...optional,
    };
    if (duration === null) {
      durationIssues.push({ rowIndex: i, kind: durationText ? "unreadable" : "missing", raw: durationText });
    }
    return row;
  });

  assertAcyclicParents(rows);

  return {
    inferred,
    hasHeader,
    mappedByHeader,
    headerCells: hasHeader ? firstCells : [],
    columns,
    rows,
    durationIssues,
    valueIssues,
  };
};

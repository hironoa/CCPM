/** 時間・日単位の入力を時間数に変換する。 */
export const parseDurationInput = (
  text: string,
  hoursPerDay: number,
  options?: { allowZero?: boolean },
): number | null => {
  const value = text.normalize("NFKC").trim();
  const match = /^(\d+(?:\.\d+)?|\.\d+)\s*(h|時間|d|日|人日)?$/i.exec(value);
  const hours = value === "半日"
    ? 0.5 * hoursPerDay
    : match
      ? Number(match[1]) * (/^(d|日|人日)$/i.test(match[2] ?? "") ? hoursPerDay : 1)
      : NaN;
  if (!Number.isFinite(hours) || hours < 0 || (hours === 0 && !options?.allowZero)) return null;
  const rounded = Math.round((hours + Number.EPSILON) * 100) / 100;
  return Number.isFinite(rounded) && (rounded > 0 || (rounded === 0 && options?.allowZero)) ? rounded : null;
};

/** 下書きの確定結果。数値が同じ場合は共有アクションを呼ばない。 */
export const resolveDurationDraft = (
  draft: string,
  currentValue: number,
  hoursPerDay: number,
  options: { allowZero?: boolean; resetValue?: number; edited?: boolean } = {},
): { kind: "unchanged" } | { kind: "invalid" } | { kind: "update"; value: number } => {
  if (options.edited === false) return { kind: "unchanged" };
  const value = options.allowZero && draft.trim() === "" && options.resetValue !== undefined
    ? options.resetValue
    : parseDurationInput(draft, hoursPerDay, options);
  if (value === null) return { kind: "invalid" };
  return value === currentValue ? { kind: "unchanged" } : { kind: "update", value };
};

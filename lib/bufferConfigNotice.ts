export type BufferConfigChange =
  | { kind: "none" }
  | { kind: "type"; fromLabel: string; toLabel: string; ratio: number }
  | { kind: "ratio"; fromRatio: number; toRatio: number };

export const BUFFER_TYPE_LABEL: Record<"ratio" | "hours" | "endDate", string> = {
  ratio: "比率",
  hours: "時間",
  endDate: "終了日",
};

export const describeBufferConfigChange = (input: {
  enableCcpmMode: boolean;
  currentType: string;
  currentRatio: number;
  nextRatio: number;
}): BufferConfigChange => {
  if (!input.enableCcpmMode) {
    return { kind: "none" };
  }

  if (input.currentType !== "ratio") {
    const fromLabel = Object.prototype.hasOwnProperty.call(
      BUFFER_TYPE_LABEL,
      input.currentType,
    )
      ? BUFFER_TYPE_LABEL[input.currentType as keyof typeof BUFFER_TYPE_LABEL]
      : input.currentType;

    return {
      kind: "type",
      fromLabel,
      toLabel: BUFFER_TYPE_LABEL.ratio,
      ratio: input.nextRatio,
    };
  }

  if (input.currentRatio === input.nextRatio) {
    return { kind: "none" };
  }

  return {
    kind: "ratio",
    fromRatio: input.currentRatio,
    toRatio: input.nextRatio,
  };
};

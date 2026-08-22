export type FeverZone = "safe" | "warning" | "danger";

export interface FeverZoneThresholds {
  startYellow: number;
  endYellow: number;
  startRed: number;
  endRed: number;
}

export const FEVER_ZONE_LABEL: Record<FeverZone, string> = {
  safe: "安全",
  warning: "注意",
  danger: "危険",
};

export const resolveFeverZone = ({
  ccProgress,
  bufferConsumption,
  thresholds,
}: {
  ccProgress: number;
  bufferConsumption: number;
  thresholds: FeverZoneThresholds;
}): FeverZone => {
  const clampedCcProgress = Math.min(100, Math.max(0, ccProgress));
  const f = clampedCcProgress / 100;
  const greenUpperLimit =
    thresholds.startYellow +
    (thresholds.endYellow - thresholds.startYellow) * f;
  const yellowUpperLimit =
    thresholds.startRed + (thresholds.endRed - thresholds.startRed) * f;

  if (bufferConsumption <= greenUpperLimit) return "safe";
  if (bufferConsumption <= yellowUpperLimit) return "warning";
  return "danger";
};

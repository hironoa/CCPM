/** 工数の集計・差分に生じる浮動小数点誤差を除く（小数4桁）。 */
export const roundWorkHours = (hours: number): number => Math.round(hours * 1e4) / 1e4;

export const sumWorkHours = (logs: readonly { hours: number }[]): number =>
  roundWorkHours(logs.reduce((sum, log) => sum + log.hours, 0));


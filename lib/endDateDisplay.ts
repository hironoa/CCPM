/** 終了境界がローカルの深夜ちょうどなら、表示には暦上の前日を使う。入力は変更しない。 */
export const getDisplayEndDate = (date: Date | string): Date => {
  const result = new Date(date);
  if (
    result.getHours() === 0 &&
    result.getMinutes() === 0 &&
    result.getSeconds() === 0 &&
    result.getMilliseconds() === 0
  ) {
    result.setDate(result.getDate() - 1);
  }
  return result;
};

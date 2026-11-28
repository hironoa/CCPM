/** 元の範囲は更新しない。上方向も元の先頭を基準に逆順の周期で対応させる。 */
export const getFillRows = (top: number, bottom: number, targetTop: number, targetBottom: number): { source: number; target: number }[] => {
  if (bottom < top) return [];
  const height = bottom - top + 1;
  const rows: { source: number; target: number }[] = [];
  for (let target = Math.max(0, targetTop); target <= targetBottom; target++) {
    if (target >= top && target <= bottom) continue;
    rows.push({ source: top + ((target - top) % height + height) % height, target });
  }
  return rows;
};

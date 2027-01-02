/** Choose a page boundary outside ordinary rows; oversized rows must be split. */
export function nextPdfPageEnd(
  start: number,
  availableHeight: number,
  totalHeight: number,
  rows: ReadonlyArray<{ top: number; bottom: number }>,
): number {
  let end = Math.min(totalHeight, start + availableHeight);
  const crossing = rows.find((row) => row.top < end && row.bottom > end);
  if (crossing && crossing.top > start + 1 && crossing.bottom - crossing.top <= availableHeight) {
    end = crossing.top;
  }
  return end;
}

/** CSS background positions for a cell in an evenly divided sprite sheet. */
export function relicPosition(cell: number, columns: number, rows: number): string {
  const x = columns > 1 ? (cell % columns) * 100 / (columns - 1) : 0;
  const y = rows > 1 ? Math.floor(cell / columns) * 100 / (rows - 1) : 0;
  return `${x}% ${y}%`;
}

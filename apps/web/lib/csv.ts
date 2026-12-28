type Cell = string | number | boolean | null | undefined;

/**
 * Rows to CSV text, header first. Spreadsheets run any cell that starts with = + - @ as a formula,
 * and notes or an imported list can hold one, so text like that gets a leading apostrophe.
 */
export function toCsv(rows: Cell[][]): string {
  const cell = (value: Cell) => {
    if (value === null || value === undefined) return "";
    if (typeof value !== "string") return String(value);
    const safe = /^[\s]*[=+\-@\t\r]/.test(value) ? `'${value}` : value;
    return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
  };
  // The byte order mark is what makes Excel read accents correctly.
  return "\uFEFF" + rows.map((row) => row.map(cell).join(",")).join("\r\n") + "\r\n";
}

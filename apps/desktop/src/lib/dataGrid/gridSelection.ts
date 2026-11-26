export type GridCellValue = string | number | boolean | null;

export interface CellPosition {
  rowIndex: number;
  colIndex: number;
}

export interface CellSelectionRange {
  startRow: number;
  endRow: number;
  startCol: number;
  endCol: number;
}

export interface SelectionData {
  columns: string[];
  rows: GridCellValue[][];
}

export interface CellSelectionMatrix extends SelectionData {
  rowIndexes: number[];
  columnIndexes: number[];
}

export interface SelectionSummary {
  cellCount: number;
  rowCount: number;
  numericCount: number;
  sum: number;
  average: number | null;
}

export interface SelectionSummaryOptions {
  /**
   * Resolves a cell to the number it contributes to SUM/AVG. Defaults to plain
   * numbers and numeric text. Grids whose cells hold typed scalar literals (the
   * MongoDB collection grid keeps `NumberLong("7")` / `{"$numberDecimal":"-1.5"}`
   * as text) pass their own resolver, otherwise every wrapped value — negatives
   * included — is silently dropped from the total.
   */
  numericValue?: (value: GridCellValue) => number | undefined;
}

export type DataGridPasteFormat = "auto" | "csv" | "tsv" | "text";

export class DataGridPasteParseError extends Error {
  constructor(readonly format: "csv" | "tsv") {
    super(`Invalid ${format.toUpperCase()} clipboard data`);
    this.name = "DataGridPasteParseError";
  }
}

function parseDelimitedClipboard(text: string, delimiter: "," | "\t", rejectUnquotedTabs = false): { rows: string[][]; hasQuotedField: boolean; hasEscapedQuote: boolean } | null {
  const rows: string[][] = [];
  let row: string[] = [];
  let start = text.startsWith("\uFEFF") ? 1 : 0;
  let hasQuotedField = false;
  let hasEscapedQuote = false;
  while (start <= text.length) {
    let end = start;
    let value: string;
    if (text[start] === '"') {
      hasQuotedField = true;
      end = text.indexOf('"', start + 1);
      while (end !== -1 && text[end + 1] === '"') {
        hasEscapedQuote = true;
        end = text.indexOf('"', end + 2);
      }
      if (end === -1) return null;
      value = text.slice(start + 1, end).replaceAll('""', '"');
      end++;
      const separator = text[end];
      if (separator !== undefined && separator !== delimiter && separator !== "\r" && separator !== "\n") return null;
    } else {
      while (end < text.length && text[end] !== delimiter && text[end] !== "\r" && text[end] !== "\n") {
        if ((rejectUnquotedTabs && text[end] === "\t") || (delimiter === "," && text[end] === '"')) return null;
        end++;
      }
      value = text.slice(start, end);
    }

    row.push(value);
    start = end + 1;
    if (text[end] === delimiter) continue;
    rows.push(row);
    row = [];
    if (text[end] === "\r" && text[start] === "\n") start++;
    if (start >= text.length) break;
  }

  return { rows, hasQuotedField, hasEscapedQuote };
}

function parseClipboardCsv(text: string): string[][] | null {
  if (!text.includes(",")) return null;
  const parsed = parseDelimitedClipboard(text, ",", true);
  if (!parsed) return null;

  // A single unquoted line with commas could just be one cell. A rectangular
  // set of records or a correctly quoted row provides stronger CSV evidence.
  const records = parsed.rows.filter((row) => row.length > 1 || row[0] !== "");
  const columnCount = records[0]?.length ?? 0;
  if (columnCount < 2 || (!parsed.hasQuotedField && records.length < 2) || records.some((row) => row.length !== columnCount)) return null;
  return parsed.rows;
}

export function parseClipboardTable(text: string, format: DataGridPasteFormat = "auto"): string[][] {
  if (format === "text") return [[text]];
  if (format === "csv" || format === "tsv") {
    const parsed = parseDelimitedClipboard(text, format === "csv" ? "," : "\t");
    if (!parsed) throw new DataGridPasteParseError(format);
    return parsed.rows;
  }

  // Excel quotes TSV fields with embedded tabs, line breaks, or escaped quotes.
  // Keep ambiguous literal quotes intact when Auto sees none of those signals.
  if (text.includes('"')) {
    const tsv = parseDelimitedClipboard(text, "\t");
    if (tsv?.hasQuotedField && (tsv.hasEscapedQuote || tsv.rows.some((row) => row.some((value) => /[\t\r\n]/.test(value))))) return tsv.rows;
  }
  const csvRows = parseClipboardCsv(text);
  if (csvRows) return csvRows;
  const normalized = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n").replace(/\n$/, "");
  if (!normalized) return [[""]];
  return normalized.split("\n").map((row) => row.split("\t"));
}

export function normalizeSelectedColumnIndexes(columnIndexes: Iterable<number>): number[] {
  return [...new Set(columnIndexes)].filter((index) => index >= 0).sort((a, b) => a - b);
}

export function dedupeColumnIndexes(columnIndexes: Iterable<number>): number[] {
  // Deduplicate while preserving the first visible occurrence (insertion order)
  // instead of numeric order. Used by the copy/extractor path so drag-reordered
  // columns stay in the order the user sees them.
  return [...new Set(columnIndexes)].filter((index) => index >= 0);
}

export function normalizeSelectionRange(anchor: CellPosition, focus: CellPosition): CellSelectionRange {
  return {
    startRow: Math.min(anchor.rowIndex, focus.rowIndex),
    endRow: Math.max(anchor.rowIndex, focus.rowIndex),
    startCol: Math.min(anchor.colIndex, focus.colIndex),
    endCol: Math.max(anchor.colIndex, focus.colIndex),
  };
}

export function rowSelectionRange(rowIndex: number, columnCount: number, endRowIndex = rowIndex): CellSelectionRange | null {
  if (rowIndex < 0 || endRowIndex < 0 || columnCount <= 0) return null;
  return {
    startRow: Math.min(rowIndex, endRowIndex),
    endRow: Math.max(rowIndex, endRowIndex),
    startCol: 0,
    endCol: columnCount - 1,
  };
}

export function columnSelectionRange(rowCount: number, colIndex: number, endColIndex = colIndex): CellSelectionRange | null {
  if (rowCount <= 0 || colIndex < 0 || endColIndex < 0) return null;
  return {
    startRow: 0,
    endRow: rowCount - 1,
    startCol: Math.min(colIndex, endColIndex),
    endCol: Math.max(colIndex, endColIndex),
  };
}

export function allCellsSelectionRange(rowCount: number, columnCount: number): CellSelectionRange | null {
  if (rowCount <= 0 || columnCount <= 0) return null;
  return { startRow: 0, endRow: rowCount - 1, startCol: 0, endCol: columnCount - 1 };
}

export function isCellInSelection(rowIndex: number, colIndex: number, range: CellSelectionRange | null): boolean {
  if (!range) return false;
  return rowIndex >= range.startRow && rowIndex <= range.endRow && colIndex >= range.startCol && colIndex <= range.endCol;
}

export function extractSelection(columns: readonly string[], rows: readonly GridCellValue[][], range: CellSelectionRange | null): SelectionData {
  if (!range) return { columns: [], rows: [] };

  const selectedColumns = columns.slice(range.startCol, range.endCol + 1);
  const selectedRows = rows.slice(range.startRow, range.endRow + 1).map((row) => row.slice(range.startCol, range.endCol + 1));

  return { columns: selectedColumns, rows: selectedRows };
}

export function extractColumnsSelection(columns: readonly string[], rows: readonly GridCellValue[][], selectedColumnIndexes: Iterable<number>): SelectionData {
  const normalizedIndexes = normalizeSelectedColumnIndexes(selectedColumnIndexes).filter((index) => index < columns.length);
  if (normalizedIndexes.length === 0) return { columns: [], rows: [] };

  return {
    columns: normalizedIndexes.map((index) => columns[index]),
    rows: rows.map((row) => normalizedIndexes.map((index) => row[index] ?? null)),
  };
}

/** Plain numbers and numeric text; booleans, null and everything else never take part. */
export function plainSelectionNumericValue(value: GridCellValue): number | undefined {
  if (typeof value === "number") return Number.isFinite(value) ? value : undefined;
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  const numeric = Number(trimmed);
  return Number.isFinite(numeric) ? numeric : undefined;
}

export function summarizeSelection(selection: SelectionData, options: SelectionSummaryOptions = {}): SelectionSummary {
  const numericValue = options.numericValue ?? plainSelectionNumericValue;
  let numericCount = 0;
  let sum = 0;

  for (const row of selection.rows) {
    for (const value of row) {
      const resolved = numericValue(value);
      if (resolved === undefined || !Number.isFinite(resolved)) continue;
      numericCount += 1;
      sum += resolved;
    }
  }

  return {
    cellCount: selection.rows.reduce((count, row) => count + row.length, 0),
    rowCount: selection.rows.length,
    numericCount,
    sum,
    average: numericCount > 0 && Number.isFinite(sum) ? sum / numericCount : null,
  };
}

export function createPendingSelectionSummary(cellCount: number, rowCount: number): SelectionSummary {
  return {
    cellCount,
    rowCount,
    numericCount: 0,
    sum: 0,
    average: null,
  };
}

export function formatSelectionAggregate(value: number, locales?: Intl.LocalesArgument): string {
  const normalized = Object.is(value, -0) ? 0 : value;
  return Number.isInteger(normalized) ? String(normalized) : normalized.toLocaleString(locales, { maximumFractionDigits: 12 });
}

export function formatSelectionAverage(value: number | null | undefined, locales?: Intl.LocalesArgument): string {
  return typeof value === "number" && Number.isFinite(value) ? formatSelectionAggregate(value, locales) : "—";
}

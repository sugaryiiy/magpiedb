import { stringifyJsonPreservingLargeNumbers } from "@/lib/common/safeJsonFormat";
import { validateDataGridExtractorOptions, type DataGridExtractColumn, type DataGridExtractRequest, type DataGridExtractResult } from "./dataGridCopyExtractor";

/** Format the standard grid clipboard formats without a backend round trip. */
export function localGridCopy(request: DataGridExtractRequest): DataGridExtractResult | undefined {
  const { extractor, selectedColumnIndexes, columns, rows } = request;
  const isRaw = extractor === "raw";
  const isTsv = extractor === "tsv" || extractor === "tsv-with-headers";
  const isCsv = extractor === "csv" || extractor === "csv-with-headers";
  const isJson = extractor === "json" || extractor === "json-lines";
  if (!isRaw && !isTsv && !isCsv && !isJson) return undefined;

  const selectedColumns = selectedColumnIndexes.map((index) => columns[index]!);
  if (isJson) return localGridJsonCopy(request, selectedColumns);
  if (isCsv) {
    const validationError = validateDataGridExtractorOptions(extractor, request.options);
    if (validationError) throw new Error(`Invalid CSV clipboard options: ${validationError}`);
  }

  const options = request.options.dsv;
  const rowSeparator = isRaw ? "\n" : options.rowSeparator;
  const columnSeparator = isCsv ? "," : "\t";
  const format = (value: unknown, dataCell = false) => {
    if (isRaw && value == null) return "";
    const text = value == null ? options.nullText : typeof value === "object" ? JSON.stringify(value) : String(value);
    if (isRaw) return text;
    const quote = options.quote;
    const hasSpecialCharacter = text.includes(columnSeparator) || text.includes(rowSeparator) || /[\t\r\n]/.test(text) || text.includes(quote);
    // Leave a safe NULL marker bare so it differs from the same text in a data cell.
    if (isCsv && value == null && !hasSpecialCharacter) return text;
    const needsQuote = hasSpecialCharacter || (isCsv && dataCell && text === options.nullText);
    const shouldQuote = quote && (options.quotePolicy === "always" || (options.quotePolicy === "minimal" && needsQuote));
    return shouldQuote ? quote + text.split(quote).join(quote + quote) + quote : text;
  };
  const lines = rows.map((row, index) => {
    const values = selectedColumns.map((column) => format(row[column.sourceIndex], true));
    if (!isRaw && options.includeRowHeader) values.unshift(format(index + 1));
    return values.join(columnSeparator);
  });
  if (extractor === "tsv-with-headers" || extractor === "csv-with-headers") {
    const headers = selectedColumns.map((column) => format(column.displayName));
    if (options.includeRowHeader) headers.unshift(format("#"));
    lines.unshift(headers.join(columnSeparator));
  }
  return {
    text: lines.join(rowSeparator),
    mimeType: isRaw ? "text/plain" : isCsv ? "text/csv" : "text/tab-separated-values",
    fileExtension: isRaw ? "txt" : isCsv ? "csv" : "tsv",
    rowCount: rows.length,
    columnCount: selectedColumns.length,
  };
}

function localGridJsonCopy(request: DataGridExtractRequest, columns: DataGridExtractColumn[]): DataGridExtractResult {
  const { extractor, rows, options } = request;
  const names = columns.map((column) => (options.json.camelCaseFieldNames ? lowerCamelJsonName(column.displayName) : column.displayName));
  const reserved = new Set(names);
  const emitted = new Set<string>();
  const nextSuffixes = new Map<string, number>();
  const keys = names.map((name) => {
    if (!emitted.has(name)) {
      emitted.add(name);
      return name;
    }
    let suffix = nextSuffixes.get(name) ?? 2;
    while (reserved.has(`${name}_${suffix}`)) suffix++;
    nextSuffixes.set(name, suffix + 1);
    return `${name}_${suffix}`;
  });
  const records = rows.map((row) => Object.fromEntries(columns.map((column, index) => [keys[index]!, row[column.sourceIndex] ?? null])));
  const isLines = extractor === "json-lines";
  return {
    text: isLines ? records.map((record) => stringifyJsonPreservingLargeNumbers(record)).join("\n") : stringifyJsonPreservingLargeNumbers(records, options.json.pretty ? 2 : undefined),
    mimeType: isLines ? "application/x-ndjson" : "application/json",
    fileExtension: isLines ? "jsonl" : "json",
    rowCount: rows.length,
    columnCount: columns.length,
    ...(nextSuffixes.size > 0 ? { warnings: [{ code: "duplicate-json-column-names", message: "Duplicate JSON column names were suffixed to prevent data loss." }] } : {}),
  };
}

// Match the previous clipboard extractor's casing for aliases and snake_case.
function lowerCamelJsonName(name: string): string {
  if (!name.includes("_")) return name === name.toUpperCase() ? name.toLowerCase() : name;
  const [first, ...remaining] = name.split("_").filter(Boolean);
  if (first === undefined) return name;
  return (
    first.toLowerCase() +
    remaining
      .map((word) => {
        const [initial, ...rest] = word;
        return initial!.toUpperCase() + rest.join("").toLowerCase();
      })
      .join("")
  );
}

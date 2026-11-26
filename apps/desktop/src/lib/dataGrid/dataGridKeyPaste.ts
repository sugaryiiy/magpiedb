import { isBooleanColumnType, normalizeBooleanCellValue } from "@/lib/dataGrid/dataGridBooleanColumn";
import { isNumericColumnType } from "@/lib/dataGrid/dataGridColumnType";
import { canonicalNumericReferenceValue } from "@/lib/dataGrid/dataGridForeignKeyDisplay";
import type { DatabaseType } from "@/types/database";

export interface DataGridKeyPasteColumn {
  sourceIndex: number;
  targetIndex: number;
  dataType?: string;
}

export interface DataGridKeyPasteTarget {
  id: number;
  values: readonly unknown[];
}

export type DataGridKeyPasteRowStatus = "matched" | "missing" | "duplicate-source" | "duplicate-target" | "invalid";

type KeyPastePreviewStatus = Exclude<DataGridKeyPasteRowStatus, "duplicate-source" | "duplicate-target"> | "duplicate" | "ambiguous" | "blocked" | "unchanged";

export interface DataGridKeyPastePreview {
  matchedRows: number;
  missingRows: number;
  duplicateRows: number;
  invalidRows: number;
  ambiguousRows: number;
  blockedRows: number;
  unchangedRows: number;
  previewRows: { row: number; status: KeyPastePreviewStatus; target?: string }[];
}

type DataGridKeyKind = "numeric" | "boolean" | "uuid" | "text";

const UUID_VALUE_PATTERN = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

function keyKind(dataType: string | undefined, databaseType: DatabaseType | undefined): DataGridKeyKind {
  if (isBooleanColumnType(dataType, databaseType)) return "boolean";
  if (isNumericColumnType(dataType)) return "numeric";
  if (/^(?:uuid|uniqueidentifier)$/i.test(dataType?.trim() ?? "")) return "uuid";
  return "text";
}

function keyPart(value: unknown, kind: DataGridKeyKind): string | undefined {
  if (value === null || value === undefined || value === "") return undefined;
  switch (kind) {
    case "numeric":
      if (typeof value === "number" && (!Number.isFinite(value) || (Number.isInteger(value) && !Number.isSafeInteger(value)))) return undefined;
      return typeof value === "number" || typeof value === "string" ? canonicalNumericReferenceValue(value) : undefined;
    case "boolean": {
      if (typeof value === "number" && value !== 0 && value !== 1) return undefined;
      const boolean = normalizeBooleanCellValue(value);
      return boolean === null ? undefined : String(boolean);
    }
    case "uuid":
      return typeof value === "string" && UUID_VALUE_PATTERN.test(value) ? value.toLowerCase() : undefined;
    case "text":
      return typeof value === "string" ? value : undefined;
  }
}

type KeyColumn = DataGridKeyPasteColumn & { kind: DataGridKeyKind };

function rowKey(values: readonly unknown[], columns: readonly KeyColumn[], indexName: "sourceIndex" | "targetIndex"): string | undefined {
  if (columns.length === 0) return undefined;
  const parts: string[] = [];
  for (const column of columns) {
    const part = keyPart(values[column[indexName]], column.kind);
    if (part === undefined) return undefined;
    parts.push(part);
  }
  return JSON.stringify(parts);
}

export function matchDataGridPasteRowsByKey(rows: readonly (readonly (string | null)[])[], keyColumns: readonly DataGridKeyPasteColumn[], targets: readonly DataGridKeyPasteTarget[], databaseType?: DatabaseType) {
  const columns = keyColumns.map((column) => ({ ...column, kind: keyKind(column.dataType, databaseType) }));
  const sourceKeys = rows.map((row) => rowKey(row, columns, "sourceIndex"));
  const sourceCounts = new Map<string, number>();
  for (const key of sourceKeys) {
    if (key !== undefined) sourceCounts.set(key, (sourceCounts.get(key) ?? 0) + 1);
  }

  const targetIds = new Map<string, number | null>();
  for (const { id, values } of targets) {
    const key = rowKey(values, columns, "targetIndex");
    // Keep only keys that could match an unambiguous clipboard row.
    if (key !== undefined && sourceCounts.get(key) === 1) targetIds.set(key, targetIds.has(key) ? null : id);
  }

  const matches: { sourceIndex: number; targetId: number }[] = [];
  const counts = { matched: 0, missing: 0, duplicateSource: 0, duplicateTarget: 0, invalid: 0 };
  const statuses = sourceKeys.map<DataGridKeyPasteRowStatus>((key, sourceIndex) => {
    if (key === undefined) {
      counts.invalid++;
      return "invalid";
    }
    if (sourceCounts.get(key)! > 1) {
      counts.duplicateSource++;
      return "duplicate-source";
    }
    const targetId = targetIds.get(key);
    if (targetId === undefined) {
      counts.missing++;
      return "missing";
    }
    if (targetId === null) {
      counts.duplicateTarget++;
      return "duplicate-target";
    }
    matches.push({ sourceIndex, targetId });
    counts.matched++;
    return "matched";
  });

  return { matches, statuses, counts };
}

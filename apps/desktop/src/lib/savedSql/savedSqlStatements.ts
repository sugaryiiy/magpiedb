import { buildLineStarts, cursorPositionFromLineStarts } from "@/lib/editor/workbenchCursorPosition";
import type { SqlTextRange } from "@/lib/sql/sqlStatementRanges";

// The editor excludes leading comments from executable ranges. Keep them as
// searchable descriptions while jumping to the executable text itself.
export function savedSqlStatements(sql: string, ranges: readonly SqlTextRange[]) {
  const starts = buildLineStarts(sql);
  return ranges.map((range, index) => {
    const gap = sql.slice(ranges[index - 1]?.to ?? 0, range.from);
    const comment = gap
      .replace(/^\s*;?\s*/, "")
      .replace(/^(?:--|#|\/\*)\s*|\s*\*\/\s*$/g, "")
      .trim();
    return {
      ...cursorPositionFromLineStarts(starts, sql.length, range.from),
      comment,
      sql: range.sql,
    };
  });
}

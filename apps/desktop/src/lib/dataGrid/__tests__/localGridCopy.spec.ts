import { afterEach, describe, expect, it, vi } from "vitest";
import { extractDataGridSelection } from "@/lib/backend/http";
import { parseJsonPreservingLargeNumbers } from "@/lib/common/safeJsonFormat";
import { localGridCopy } from "../localGridCopy";
import { DEFAULT_DATA_GRID_EXTRACTOR_OPTIONS, type DataGridExtractRequest } from "../dataGridCopyExtractor";

const request: DataGridExtractRequest = {
  version: 1,
  extractor: "tsv",
  columns: [
    { displayName: "a", sourceIndex: 0 },
    { displayName: "b", sourceIndex: 1 },
  ],
  selectedColumnIndexes: [1, 0],
  rows: [
    ["a\tb", 1],
    [null, "line\nnext"],
  ],
  selectionKind: "cells",
  options: DEFAULT_DATA_GRID_EXTRACTOR_OPTIONS,
};

afterEach(() => vi.unstubAllGlobals());

describe("localGridCopy", () => {
  it("copies through the backend adapter without requesting the unmigrated endpoint", async () => {
    const fetch = vi.fn().mockRejectedValue(new Error("unmigrated endpoint"));
    vi.stubGlobal("fetch", fetch);
    expect(await extractDataGridSelection(request)).toMatchObject({ text: '1\t"a\tb"\n"line\nnext"\t', rowCount: 2, columnCount: 2 });
    expect(fetch).not.toHaveBeenCalled();
  });
  it("copies a single cell including empty values", () => {
    expect(localGridCopy({ ...request, extractor: "raw", selectedColumnIndexes: [0], rows: [[null]] })?.text).toBe("");
    expect(localGridCopy({ ...request, extractor: "raw", selectedColumnIndexes: [0], rows: [["hello"]] })?.text).toBe("hello");
  });
  it("copies a selected rectangle in display order and escapes embedded delimiters", () => {
    expect(localGridCopy(request)?.text).toBe('1\t"a\tb"\n"line\nnext"\t');
    expect(localGridCopy({ ...request, extractor: "tsv-with-headers" })?.text).toBe('b\ta\n1\t"a\tb"\n"line\nnext"\t');
  });

  it("formats CSV in selected column order with headers and escaped fields", () => {
    const result = localGridCopy({
      ...request,
      extractor: "csv-with-headers",
      columns: [
        { displayName: "note,text", sourceIndex: 1 },
        { displayName: "id", sourceIndex: 0 },
      ],
      rows: [
        [1, 'Last, "First"'],
        [2, "line\nnext\tfield"],
        [3, null],
        [4, "NULL"],
      ],
      options: { ...request.options, dsv: { ...request.options.dsv, columnSeparator: ";", rowSeparator: "\r\n", nullText: "NULL", includeRowHeader: true } },
    });
    expect(result).toEqual({
      text: '#,id,"note,text"\r\n1,1,"Last, ""First"""\r\n2,2,"line\nnext\tfield"\r\n3,3,NULL\r\n4,4,"NULL"',
      mimeType: "text/csv",
      fileExtension: "csv",
      rowCount: 4,
      columnCount: 2,
    });
  });

  it("distinguishes CSV NULL from empty text with the default quote policy", () => {
    const csv = {
      ...request,
      extractor: "csv" as const,
      rows: [
        [null, 1],
        ["", 2],
      ],
    };
    expect(localGridCopy(csv)?.text).toBe('1,\n2,""');
    const options = { ...request.options, dsv: { ...request.options.dsv, quote: "'", quotePolicy: "always" as const } };
    expect(localGridCopy({ ...csv, options })?.text).toBe("'1',\n'2',''");
  });

  it("rejects conflicting CSV quote and separator settings", () => {
    const options = { ...request.options, dsv: { ...request.options.dsv, quote: "," } };
    expect(() => localGridCopy({ ...request, extractor: "csv", options })).toThrow("quote-conflicts");
  });

  it("quotes a custom NULL marker that contains a CSV delimiter", () => {
    const options = { ...request.options, dsv: { ...request.options.dsv, nullText: "not,available" } };
    const result = localGridCopy({ ...request, extractor: "csv", options, rows: [[null, 1]] });
    expect(result?.text).toBe('1,"not,available"');
  });

  it("copies JSON types and applies camel case without dropping duplicate column names", () => {
    const result = localGridCopy({
      ...request,
      extractor: "json",
      columns: [
        { displayName: "USER_ID", sourceIndex: 1 },
        { displayName: "userId", sourceIndex: 2 },
        { displayName: "userId_2", sourceIndex: 3 },
        { displayName: "payload", sourceIndex: 0 },
      ],
      selectedColumnIndexes: [0, 1, 3, 2],
      rows: [[{ active: true }, "9007199254740993", null, "kept"]],
      options: { ...request.options, json: { pretty: true, camelCaseFieldNames: true } },
    });
    expect(result).toMatchObject({
      text: '[\n  {\n    "userId": "9007199254740993",\n    "userId_2": null,\n    "payload": {\n      "active": true\n    },\n    "userid2": "kept"\n  }\n]',
      mimeType: "application/json",
      fileExtension: "json",
      rowCount: 1,
      columnCount: 4,
      warnings: [{ code: "duplicate-json-column-names" }],
    });
  });

  it("does not shadow an explicit suffixed JSON key or lose prototype-named columns", () => {
    const result = localGridCopy({
      ...request,
      extractor: "json",
      columns: ["id", "id", "id_2", "__proto__"].map((displayName, sourceIndex) => ({ displayName, sourceIndex })),
      selectedColumnIndexes: [0, 1, 2, 3],
      rows: [[1, 2, 3, "data"]],
      options: { ...request.options, json: { pretty: false, camelCaseFieldNames: false } },
    });
    expect(result?.text).toBe('[{"id":1,"id_3":2,"id_2":3,"__proto__":"data"}]');
  });

  it("copies JSON Lines locally and preserves large numeric literals within JSON values", async () => {
    const fetch = vi.fn().mockRejectedValue(new Error("unmigrated endpoint"));
    vi.stubGlobal("fetch", fetch);
    const result = await extractDataGridSelection({
      ...request,
      extractor: "json-lines",
      rows: [
        [parseJsonPreservingLargeNumbers('{"value":9007199254740993}'), "first\nline"],
        [null, false],
      ],
    });
    expect(result).toMatchObject({ text: '{"b":"first\\nline","a":{"value":9007199254740993}}\n{"b":false,"a":null}', mimeType: "application/x-ndjson", fileExtension: "jsonl", rowCount: 2, columnCount: 2 });
    expect(fetch).not.toHaveBeenCalled();
  });
});

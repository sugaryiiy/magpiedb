import { afterEach, describe, expect, it, vi } from "vitest";

import { copyToClipboard } from "@/lib/common/clipboard";
import { claimDataGridPaste, claimDataGridSelectAll, clearDataGridClipboardCopy, DataGridPasteParseError, parseDataGridClipboard, planDataGridPaste, rememberDataGridClipboardCopy } from "@/lib/dataGrid/dataGridClipboard";

afterEach(() => clearDataGridClipboardCopy());

function target(nativeClipboard: boolean): EventTarget {
  return {
    closest: () => (nativeClipboard ? {} : null),
  } as unknown as EventTarget;
}

function pasteEvent(nativeClipboard: boolean) {
  return {
    target: target(nativeClipboard),
    preventDefault: vi.fn(),
    stopPropagation: vi.fn(),
  };
}

describe("claimDataGridSelectAll", () => {
  it("blocks native page selection while the grid is loading", () => {
    const event = pasteEvent(false);

    expect(claimDataGridSelectAll(event, true, false)).toBe("block");
    expect(event.preventDefault).toHaveBeenCalledOnce();
  });

  it("selects grid data after loading", () => {
    const event = pasteEvent(false);

    expect(claimDataGridSelectAll(event, false, true)).toBe("select");
    expect(event.preventDefault).toHaveBeenCalledOnce();
  });

  it("keeps native selection for editors and empty idle grids", () => {
    const editorEvent = pasteEvent(true);
    const emptyGridEvent = pasteEvent(false);

    expect(claimDataGridSelectAll(editorEvent, true, false)).toBe("native");
    expect(claimDataGridSelectAll(emptyGridEvent, false, false)).toBe("native");
    expect(editorEvent.preventDefault).not.toHaveBeenCalled();
    expect(emptyGridEvent.preventDefault).not.toHaveBeenCalled();
  });
});

describe("claimDataGridPaste", () => {
  it("keeps native paste behavior for editors inside the grid", () => {
    const event = pasteEvent(true);

    expect(claimDataGridPaste(event, true, true)).toBe("native");
    expect(event.preventDefault).not.toHaveBeenCalled();
    expect(event.stopPropagation).not.toHaveBeenCalled();
  });

  it("owns and applies paste for editable grid selections", () => {
    const event = pasteEvent(false);

    expect(claimDataGridPaste(event, true, true)).toBe("paste");
    expect(event.preventDefault).toHaveBeenCalledOnce();
    expect(event.stopPropagation).toHaveBeenCalledOnce();
  });

  it("blocks paste for read-only results", () => {
    const event = pasteEvent(false);

    expect(claimDataGridPaste(event, false, true)).toBe("block");
    expect(event.preventDefault).toHaveBeenCalledOnce();
    expect(event.stopPropagation).toHaveBeenCalledOnce();
  });

  it("blocks paste when the grid has no selection target", () => {
    const event = pasteEvent(false);

    expect(claimDataGridPaste(event, true, false)).toBe("block");
    expect(event.preventDefault).toHaveBeenCalledOnce();
    expect(event.stopPropagation).toHaveBeenCalledOnce();
  });
});

describe("planDataGridPaste", () => {
  it("flattens a clipboard matrix within grid bounds", () => {
    expect(
      planDataGridPaste(
        [
          ["a", "b"],
          ["c", "d"],
        ],
        2,
        1,
      ),
    ).toEqual([
      { rowOffset: 0, columnOffset: 0, value: "a" },
      { rowOffset: 1, columnOffset: 0, value: "c" },
    ]);
  });

  it("returns no cells for empty bounds", () => {
    expect(planDataGridPaste([["a"]], 0, 1)).toEqual([]);
    expect(planDataGridPaste([["a"]], 1, 0)).toEqual([]);
  });
});

describe("parseDataGridClipboard", () => {
  it("splits consistent comma-separated records while preserving plain field text", () => {
    expect(parseDataGridClipboard("\uFEFF1, Ada ,\r\n,Grace,NULL\r\n")).toEqual([
      ["1", " Ada ", ""],
      ["", "Grace", "NULL"],
    ]);
  });

  it("keeps delimiters, line endings, and escaped quotes inside quoted CSV fields", () => {
    expect(parseDataGridClipboard('"Last, First","tab\tinside\r\nsecond ""line""",\r\nOther,"",end')).toEqual([
      ["Last, First", 'tab\tinside\r\nsecond "line"', ""],
      ["Other", "", "end"],
    ]);
    expect(parseDataGridClipboard('"Last, First",value')).toEqual([["Last, First", "value"]]);
  });

  it("retains ordinary tab-separated and single-column clipboard shapes", () => {
    expect(parseDataGridClipboard("with,comma\t\r\nsingle\r\nthird\tlast\r\n")).toEqual([["with,comma", ""], ["single"], ["third", "last"]]);
    expect(parseDataGridClipboard("first\rsecond\r\nthird\n")).toEqual([["first"], ["second"], ["third"]]);
    expect(parseDataGridClipboard('1\t"literal"\n2\t{"nested":"quote"}')).toEqual([
      ["1", '"literal"'],
      ["2", '{"nested":"quote"}'],
    ]);
    expect(parseDataGridClipboard("")).toEqual([[""]]);
  });

  it("recognizes quoted Excel TSV without splitting embedded tabs or line endings", () => {
    const text = '1\t"left\tright"\t"first\r\nsecond ""line"""\r\n2\tplain,comma\t';
    const rows = [
      ["1", "left\tright", 'first\r\nsecond "line"'],
      ["2", "plain,comma", ""],
    ];

    expect(parseDataGridClipboard(text)).toEqual(rows);
    expect(parseDataGridClipboard(text, "tsv")).toEqual(rows);
    expect(parseDataGridClipboard('"first\nsecond"')).toEqual([["first\nsecond"]]);
    expect(parseDataGridClipboard('1\t"said ""yes"""')).toEqual([["1", 'said "yes"']]);
  });

  it("keeps ambiguous or malformed comma text on the ordinary clipboard path", () => {
    expect(parseDataGridClipboard("Hello, world")).toEqual([["Hello, world"]]);
    expect(parseDataGridClipboard("one,two\nthree\nfour,five")).toEqual([["one,two"], ["three"], ["four,five"]]);
    expect(parseDataGridClipboard('one,two\n"unclosed,three')).toEqual([["one,two"], ['"unclosed,three']]);
  });

  it("parses explicit CSV rows without guessing their number of columns", () => {
    expect(parseDataGridClipboard("Hello, world", "csv")).toEqual([["Hello", " world"]]);
    expect(parseDataGridClipboard('\uFEFFone,"two,three"\r\nfour\r\n', "csv")).toEqual([["one", "two,three"], ["four"]]);
  });

  it("uses the selected delimiter and preserves quotes inside unquoted TSV cells", () => {
    expect(parseDataGridClipboard('one,"two,three"\t"four"\r\n', "tsv")).toEqual([['one,"two,three"', "four"]]);
    expect(parseDataGridClipboard("one\ttwo,three", "csv")).toEqual([["one\ttwo", "three"]]);
  });

  it.each([
    ["csv", 'a,"unterminated'],
    ["csv", 'a,"value" trailing'],
    ["tsv", 'a\t"unterminated'],
    ["tsv", 'a\t"value" trailing'],
  ] as const)("reports malformed quoted %s without guessing another format", (format, text) => {
    expect(() => parseDataGridClipboard(text, format)).toThrow(new DataGridPasteParseError(format));
  });

  it("preserves all separators as one cell in text mode", () => {
    const text = '\uFEFFone,"two"\tthree\r\nfour\r\n';
    expect(parseDataGridClipboard(text, "text")).toEqual([[text]]);
  });

  it("preserves the typed internal matrix when clipboard text resembles CSV", () => {
    const text = "first,value\nsecond,value";
    rememberDataGridClipboardCopy(text, [
      ["first,value", null],
      ["second,value", ""],
    ]);

    expect(parseDataGridClipboard(text)).toEqual([
      ["first,value", null],
      ["second,value", ""],
    ]);
    expect(parseDataGridClipboard(text, "csv")).toEqual([
      ["first", "value"],
      ["second", "value"],
    ]);
  });

  it("restores null values copied from the DBX grid", () => {
    rememberDataGridClipboardCopy("NULL\tNULL", [[null, "NULL"]]);

    expect(parseDataGridClipboard("NULL\tNULL")).toEqual([[null, "NULL"]]);
  });

  it("keeps null text from external clipboard content as strings", () => {
    rememberDataGridClipboardCopy("NULL", [[null]]);
    clearDataGridClipboardCopy();

    expect(parseDataGridClipboard("NULL")).toEqual([["NULL"]]);
    expect(parseDataGridClipboard("null")).toEqual([["null"]]);
  });

  it("does not reuse null metadata after a literal NULL is copied", () => {
    rememberDataGridClipboardCopy("NULL", [[null]]);
    rememberDataGridClipboardCopy("NULL", [["NULL"]]);

    expect(parseDataGridClipboard("NULL")).toEqual([["NULL"]]);
  });

  it("invalidates null metadata after another successful in-app copy", async () => {
    rememberDataGridClipboardCopy("NULL", [[null]]);
    await copyToClipboard("NULL", { navigator: { clipboard: { writeText: vi.fn() } } });

    expect(parseDataGridClipboard("NULL")).toEqual([["NULL"]]);
  });

  it("keeps null metadata when a later in-app copy fails", async () => {
    rememberDataGridClipboardCopy("NULL", [[null]]);
    await expect(copyToClipboard("NULL", { navigator: { clipboard: { writeText: vi.fn().mockRejectedValue(new Error("denied")) } } })).rejects.toThrow("Clipboard API is not available");

    expect(parseDataGridClipboard("NULL")).toEqual([[null]]);
  });

  it("preserves null positions beside cells containing tabs and newlines", () => {
    const text = "left\tinside\tNULL\nline 1\nline 2\ttail";
    rememberDataGridClipboardCopy(text, [
      ["left\tinside", null],
      ["line 1\nline 2", "tail"],
    ]);

    expect(parseDataGridClipboard(text)).toEqual([
      ["left\tinside", null],
      ["line 1\nline 2", "tail"],
    ]);
  });

  it("preserves embedded tabs and newlines even without null values", () => {
    const text = '"left\tinside"\t"line 1\nline 2"';
    rememberDataGridClipboardCopy(text, [["left\tinside", "line 1\nline 2"]]);

    expect(parseDataGridClipboard(text)).toEqual([["left\tinside", "line 1\nline 2"]]);
  });

  it("restores null positions after copied headers", () => {
    rememberDataGridClipboardCopy("name\tnote\nAda\tNULL", [["Ada", null]], ["name", "note"]);

    expect(parseDataGridClipboard("name\tnote\nAda\tNULL")).toEqual([
      ["name", "note"],
      ["Ada", null],
    ]);
  });
});

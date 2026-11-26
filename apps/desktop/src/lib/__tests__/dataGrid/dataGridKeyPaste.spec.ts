import { describe, expect, it } from "vitest";
import { matchDataGridPasteRowsByKey, type DataGridKeyPasteColumn } from "@/lib/dataGrid/dataGridKeyPaste";

const NUMERIC_KEY: DataGridKeyPasteColumn = { sourceIndex: 0, targetIndex: 0, dataType: "bigint" };

describe("matchDataGridPasteRowsByKey", () => {
  it("matches both parts of a composite key in clipboard order, independently of target order", () => {
    const result = matchDataGridPasteRowsByKey(
      [
        ["note 1", "42", "south"],
        ["note 2", "7", "north"],
        ["note 3", "42", "north"],
        ["note 4", "7", "south"],
      ],
      [
        { sourceIndex: 2, targetIndex: 0, dataType: "text" },
        { sourceIndex: 1, targetIndex: 2, dataType: "int" },
      ],
      [
        { id: 0, values: ["north", "old note", 42] },
        { id: 1, values: ["north", "old note", 7] },
        { id: 2, values: ["south", "old note", 42] },
      ],
    );

    expect(result.matches).toEqual([
      { sourceIndex: 0, targetId: 2 },
      { sourceIndex: 1, targetId: 1 },
      { sourceIndex: 2, targetId: 0 },
    ]);
    expect(result.statuses).toEqual(["matched", "matched", "matched", "missing"]);
  });

  it("skips every duplicate source row and skips ambiguous targets, missing rows and incomplete keys", () => {
    const result = matchDataGridPasteRowsByKey(
      [["01"], ["1e0"], ["2"], ["3"], [], [null], [""], ["not an ID"], ["4"]],
      [NUMERIC_KEY],
      [
        { id: 7, values: [1] },
        { id: 8, values: [2] },
        { id: 9, values: ["2.0"] },
        { id: 10, values: [4] },
      ],
    );

    expect(result.matches).toEqual([{ sourceIndex: 8, targetId: 10 }]);
    expect(result.statuses).toEqual(["duplicate-source", "duplicate-source", "duplicate-target", "missing", "invalid", "invalid", "invalid", "invalid", "matched"]);
    expect(result.counts).toEqual({ matched: 1, missing: 1, duplicateSource: 2, duplicateTarget: 1, invalid: 4 });
  });

  it("keeps wide integers and exact decimals distinct and ignores rounded JS targets", () => {
    const result = matchDataGridPasteRowsByKey(
      [["9007199254740992"], ["9007199254740993"], ["1.0000000000000000010"], ["1.000000000000000002"], ["9007199254740994"]],
      [{ ...NUMERIC_KEY, dataType: "decimal(30,18)" }],
      [
        { id: 1, values: ["9007199254740992"] },
        { id: 2, values: ["9007199254740993"] },
        { id: 3, values: ["1.000000000000000001"] },
        { id: 4, values: ["1.000000000000000002"] },
        { id: 5, values: [9007199254740994] },
      ],
    );

    expect(result.matches.map((match) => match.targetId)).toEqual([1, 2, 3, 4]);
    expect(result.counts.missing).toBe(1);
  });

  it("preserves case, surrounding whitespace, leading zeros and tuple boundaries for text keys", () => {
    const result = matchDataGridPasteRowsByKey(
      [
        ["001", " a"],
        ["1", " a"],
        ["001", "a"],
        ["001", " A"],
        ["a\u0000b", "c"],
        ["a", "b\u0000c"],
      ],
      [
        { sourceIndex: 0, targetIndex: 0, dataType: "text" },
        { sourceIndex: 1, targetIndex: 1, dataType: "text" },
      ],
      [
        { id: 5, values: ["001", " a"] },
        { id: 6, values: [1, " a"] },
        { id: 7, values: ["a\u0000b", "c"] },
        { id: 8, values: ["a", "b\u0000c"] },
      ],
    );

    expect(result.matches.map((match) => match.targetId)).toEqual([5, 7, 8]);
    expect(result.counts.missing).toBe(3);
  });

  it("normalizes boolean and UUID spellings when their database types are known", () => {
    const lowercase = "de305d54-75b4-431b-adb2-eb6b9e546014";
    const uppercase = lowercase.toUpperCase();
    const result = matchDataGridPasteRowsByKey(
      [
        ["TRUE", uppercase],
        ["0", lowercase],
        ["false", "bad uuid"],
      ],
      [
        { sourceIndex: 0, targetIndex: 0, dataType: "bit" },
        { sourceIndex: 1, targetIndex: 1, dataType: "uniqueidentifier" },
      ],
      [
        { id: 1, values: [true, lowercase] },
        { id: 2, values: [false, uppercase] },
      ],
      "sqlserver",
    );

    expect(result.matches.map((match) => match.targetId)).toEqual([1, 2]);
    expect(result.counts.invalid).toBe(1);
  });
});

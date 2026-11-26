// @vitest-environment happy-dom

import { createApp, defineComponent, h, markRaw, nextTick, type App, type PropType } from "vue";
import { createPinia, setActivePinia } from "pinia";
import { afterEach, describe, expect, it, vi } from "vitest";
import i18n from "@/i18n";
import type { QueryResult } from "@/types/database";
import type { CustomSaveHandler } from "@/composables/useDataGridEditor";
import { buildMongoUpdateDocument } from "@/lib/mongo/mongoDocumentValues";
import { clearDataGridClipboardCopy, rememberDataGridClipboardCopy } from "@/lib/dataGrid/dataGridClipboard";
import { uniqueDataGridColumnOrderKeys } from "@/lib/dataGrid/dataGridColumnOrder";
import { TooltipProvider } from "@/components/ui/tooltip";

const readTextFromClipboard = vi.hoisted(() => vi.fn<() => Promise<string>>());

vi.mock("@/lib/common/clipboard", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/common/clipboard")>()),
  readTextFromClipboard,
}));

// DataGrid.vue imports RecycleScroller directly (no global registration),
// so the module itself must be stubbed for deterministic row rendering.
vi.mock("vue-virtual-scroller", async () => {
  const { defineComponent, h } = await import("vue");
  return {
    RecycleScroller: defineComponent({
      props: {
        items: {
          type: Array as PropType<unknown[]>,
          default: () => [],
        },
      },
      setup(props, { attrs, slots }) {
        return () =>
          h(
            "div",
            attrs,
            props.items.map((item) => slots.default?.({ item })),
          );
      },
    }),
  };
});

vi.mock("@/composables/useDataGridColumnResize", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/composables/useDataGridColumnResize")>();
  const { ref } = await import("vue");
  return {
    ...actual,
    useDataGridColumnResize: () => ({
      initColumnWidths: vi.fn(),
      onResizeStart: vi.fn(),
      autoFitColumn: vi.fn(),
      renderedColumnWidths: ref([120, 120, 120, 120]),
      totalWidth: ref(480),
      columnVars: ref({ "--total-w": "480px" }),
      getIsResizing: () => false,
    }),
  };
});

import DataGrid from "../DataGrid.vue";
import { useSettingsStore } from "@/stores/settingsStore";

const RecycleScroller = defineComponent({
  props: {
    items: {
      type: Array as PropType<unknown[]>,
      default: () => [],
    },
  },
  setup(props, { attrs, slots }) {
    return () =>
      h(
        "div",
        attrs,
        props.items.map((item) => slots.default?.({ item })),
      );
  },
});

const mountedApps: Array<{ app: App; host: HTMLElement }> = [];

function defaultResult(): QueryResult {
  return {
    columns: ["c0", "hidden", "c2", "c3"],
    rows: [[1, null, "seed-2", "seed-3"]],
    affected_rows: 0,
    execution_time_ms: 0,
  };
}

interface MountGridOptions {
  result?: QueryResult;
  tableName?: string;
  quickEntry?: boolean;
  hideNullColumns?: boolean;
  readonlyColumnIndexes?: number[];
  databaseType?: "dameng" | "mongodb";
  customSaveHandler?: CustomSaveHandler;
  pageLimit?: number;
}

function mountGrid(options: MountGridOptions = {}) {
  const pinia = createPinia();
  setActivePinia(pinia);
  const settingsStore = useSettingsStore();
  settingsStore.updateEditorSettings({ dataGridRenderMode: "canvas", dataGridHideNullColumns: options.hideNullColumns ?? false, dataGridQuickEntry: options.quickEntry ?? false });
  const gridResult = markRaw(options.result ?? defaultResult());

  const host = document.createElement("div");
  document.body.append(host);
  const Root = defineComponent({
    setup() {
      return () =>
        h(
          TooltipProvider,
          { delayDuration: 0 },
          {
            default: () =>
              h(DataGrid, {
                result: gridResult,
                databaseType: options.databaseType ?? "dameng",
                context: "table-data",
                editable: true,
                pageLimit: options.pageLimit,
                customSaveHandler: options.customSaveHandler,
                readonlyColumnIndexes: options.readonlyColumnIndexes,
                tableMeta: {
                  tableName: options.tableName ?? "paste_target",
                  columns: gridResult.columns.map((name, index) => ({
                    name,
                    data_type: index === 0 ? "int" : "varchar",
                    is_nullable: index !== 0,
                    column_default: null,
                    is_primary_key: index === 0,
                    extra: null,
                  })),
                  primaryKeys: ["c0"],
                },
              }),
          },
        );
    },
  });
  const app = createApp(Root);
  app.use(pinia);
  app.use(i18n);
  app.component("RecycleScroller", RecycleScroller);
  app.mount(host);
  settingsStore.updateEditorSettings({ dataGridRenderMode: "dom" });
  const mounted = { app, host };
  mountedApps.push(mounted);
  return mounted;
}

async function settle() {
  await nextTick();
  await Promise.resolve();
  await nextTick();
}

function gridRoot(host: HTMLElement): HTMLElement {
  const root = host.querySelector<HTMLElement>("[data-grid-root]");
  if (!root) throw new Error("Data grid root not found");
  return root;
}

async function addBlankRow(host: HTMLElement) {
  gridRoot(host).dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ctrlKey: true, key: "n" }));
  await settle();
  const editor = host.querySelector<HTMLElement>(".cell-edit-input");
  editor?.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key: "Escape" }));
  await settle();
}

async function selectCell(cell: HTMLElement, options: { shiftKey?: boolean; ctrlKey?: boolean } = {}) {
  cell.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 0, ...options }));
  window.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, cancelable: true, button: 0, ...options }));
  await settle();
}

async function selectRowNumber(row: HTMLElement) {
  const rowNumber = row.querySelector<HTMLElement>(".data-grid-row-number");
  if (!rowNumber) throw new Error("Row number not found");
  rowNumber.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 0 }));
  window.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, cancelable: true, button: 0 }));
  await settle();
}

async function selectColumnHeader(host: HTMLElement, actualColumnIndex: number) {
  const header = host.querySelector<HTMLElement>(`[data-grid-column-index="${actualColumnIndex}"]`);
  if (!header) throw new Error(`Column header not found: ${actualColumnIndex}`);
  header.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 }));
  await settle();
}

async function paste(host: HTMLElement, text: string, trigger: "native" | "shortcut" = "native") {
  if (trigger === "shortcut") {
    readTextFromClipboard.mockResolvedValueOnce(text);
    gridRoot(host).dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ctrlKey: true, key: "v" }));
    await settle();
    return;
  }
  const event = new Event("paste", { bubbles: true, cancelable: true });
  Object.defineProperty(event, "clipboardData", { value: { getData: () => text } });
  gridRoot(host).dispatchEvent(event);
  await settle();
}

function pastePreview(): HTMLElement {
  const dialog = document.querySelector<HTMLElement>('[data-grid-paste-preview][data-state="open"]');
  if (!dialog) throw new Error("Paste preview not found");
  return dialog;
}

function pastePreviewImpact(): number[] {
  return [...pastePreview().querySelectorAll("dl dd")].map((description) => Number(description.textContent));
}

async function choosePastePreviewOption(selector: string, value: string) {
  const select = pastePreview().querySelector<HTMLSelectElement>(selector);
  if (!select) throw new Error(`Paste preview select not found: ${selector}`);
  select.value = value;
  select.dispatchEvent(new Event("change", { bubbles: true }));
  await settle();
}

function pastePreviewMapping(): string[] {
  return [...pastePreview().querySelectorAll<HTMLSelectElement>("[data-grid-paste-map-column]")].map((select) => select.value);
}

async function openPasteSpecial(cell: HTMLElement, text: string) {
  cell.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 12, clientY: 12 }));
  await settle();
  const action = [...document.querySelectorAll<HTMLButtonElement>("[data-dbx-context-menu] button")].find((button) => button.textContent?.trim() === i18n.global.t("grid.pasteSpecial"));
  if (!action) throw new Error("Paste Special action not found");
  readTextFromClipboard.mockResolvedValueOnce(text);
  action.click();
  await settle();
}

async function usePastePreviewHeaders() {
  const headerToggle = pastePreview().querySelector<HTMLInputElement>('input[type="checkbox"]');
  if (!headerToggle) throw new Error("Paste preview header checkbox not found");
  headerToggle.click();
  await settle();
}

function pastePreviewRowStatuses(): string[] {
  return [...pastePreview().querySelectorAll<HTMLElement>("[data-grid-paste-row-status]")].map((row) => row.dataset.gridPasteRowStatus ?? "");
}

async function applyPastePreview() {
  const apply = pastePreview().querySelector<HTMLButtonElement>("[data-grid-paste-preview-apply]");
  if (!apply || apply.disabled) throw new Error("Paste preview cannot be applied");
  apply.click();
  await settle();
}

function pendingRows(host: HTMLElement, existingRowCount = 1): HTMLElement[] {
  return [...host.querySelectorAll<HTMLElement>(".data-grid-row")].slice(existingRowCount);
}

function displayRows(host: HTMLElement): HTMLElement[] {
  return [...host.querySelectorAll<HTMLElement>(".data-grid-row")];
}

function visibleCells(row: HTMLElement): HTMLElement[] {
  return [...row.querySelectorAll<HTMLElement>("[data-visible-col-index]")];
}

function visibleCellTexts(row: HTMLElement): Array<string | undefined> {
  return visibleCells(row).map((cell) => cell.textContent?.trim());
}

afterEach(() => {
  readTextFromClipboard.mockReset();
  clearDataGridClipboardCopy();
  for (const { app, host } of mountedApps.splice(0)) {
    app.unmount();
    host.remove();
  }
});

describe("DataGrid multi-row clipboard paste", () => {
  it("expands beyond pre-added blank rows when pasted rows exceed them", async () => {
    const { host } = mountGrid();
    await settle();
    for (let index = 0; index < 5; index++) await addBlankRow(host);

    const blankRows = pendingRows(host);
    expect(blankRows).toHaveLength(5);
    await selectCell(visibleCells(blankRows[0]!)[0]!);
    await selectCell(visibleCells(blankRows[4]!)[0]!, { shiftKey: true });
    await paste(host, "1\n2\n3\n4\n5\n6\n7\n8\n9\n10");

    const rows = pendingRows(host);
    expect(rows).toHaveLength(10);
    expect(rows.map((row) => visibleCellTexts(row)[0])).toEqual(["1", "2", "3", "4", "5", "6", "7", "8", "9", "10"]);
    expect(visibleCellTexts(rows.at(-1)!)[0]).toBe("10");
  });

  it("reuses exactly enough pre-added blank rows without adding an extra row", async () => {
    const { host } = mountGrid();
    await settle();
    for (let index = 0; index < 10; index++) await addBlankRow(host);

    const blankRows = pendingRows(host);
    expect(blankRows).toHaveLength(10);
    await selectCell(visibleCells(blankRows[0]!)[0]!);
    await selectCell(visibleCells(blankRows[9]!)[0]!, { shiftKey: true });
    await paste(host, "1\n2\n3\n4\n5\n6\n7\n8\n9\n10");

    const rows = pendingRows(host);
    expect(rows).toHaveLength(10);
    expect(rows.map((row) => visibleCellTexts(row)[0])).toEqual(["1", "2", "3", "4", "5", "6", "7", "8", "9", "10"]);
    expect(visibleCellTexts(rows.at(-1)!)[0]).toBe("10");
  });

  it("keeps extra pre-added blank rows when the clipboard has fewer rows", async () => {
    const { host } = mountGrid();
    await settle();
    for (let index = 0; index < 10; index++) await addBlankRow(host);

    const blankRows = pendingRows(host);
    await selectCell(visibleCells(blankRows[0]!)[0]!);
    await selectCell(visibleCells(blankRows[9]!)[0]!, { shiftKey: true });
    await paste(host, "1\n2\n3\n4\n5");

    const rows = pendingRows(host);
    expect(rows).toHaveLength(10);
    expect(visibleCellTexts(rows[0]!)[0]).toBe("1");
    expect(visibleCellTexts(rows[4]!)[0]).toBe("5");
    expect(visibleCellTexts(rows[5]!)[0]).toBe("NULL");
    expect(visibleCellTexts(rows[9]!)[0]).toBe("NULL");
  });

  it("keeps single-cell auto expansion with pre-added blank rows", async () => {
    const { host } = mountGrid();
    await settle();
    for (let index = 0; index < 5; index++) await addBlankRow(host);

    const blankRows = pendingRows(host);
    await selectCell(visibleCells(blankRows[0]!)[0]!);
    await paste(host, "1\n2\n3\n4\n5\n6\n7\n8\n9\n10");

    const rows = pendingRows(host);
    expect(rows).toHaveLength(10);
    expect(rows.map((row) => visibleCellTexts(row)[0])).toEqual(["1", "2", "3", "4", "5", "6", "7", "8", "9", "10"]);
    expect(visibleCellTexts(rows.at(-1)!)[0]).toBe("10");
  });

  it("preserves visible column mapping for a multi-row selection", async () => {
    const { host } = mountGrid({ hideNullColumns: true });
    await settle();
    for (let index = 0; index < 5; index++) await addBlankRow(host);

    const blankRows = pendingRows(host);
    await selectCell(visibleCells(blankRows[0]!)[1]!);
    await selectCell(visibleCells(blankRows[4]!)[1]!, { shiftKey: true });
    const clipboardRows = Array.from({ length: 10 }, (_, index) => `value-${index + 1}\tnote-${index + 1}`).join("\n");
    await paste(host, clipboardRows);

    const rows = pendingRows(host);
    expect(rows).toHaveLength(10);
    expect(visibleCellTexts(rows[0]!)).toEqual(["NULL", "value-1", "note-1"]);
    expect(visibleCellTexts(rows.at(-1)!)).toEqual(["NULL", "value-10", "note-10"]);
  });

  it("starts at the selected visible column, skips hidden columns, and appends rows", async () => {
    const { host } = mountGrid({ hideNullColumns: true });
    await settle();
    await addBlankRow(host);

    const [blankRow] = pendingRows(host);
    expect(blankRow).toBeDefined();
    const cells = visibleCells(blankRow!);
    expect(cells).toHaveLength(3);
    await selectCell(cells[1]!);
    expect(cells[1]!.className).toContain("cell-selected");
    await paste(host, "a\tb\nc\td");

    const rows = pendingRows(host);
    expect(rows).toHaveLength(2);
    expect(visibleCellTexts(rows[0]!)).toEqual(["NULL", "a", "b"]);
    expect(visibleCellTexts(rows[1]!)).toEqual(["NULL", "c", "d"]);
  });

  it("appends rows from the terminal quick-entry draft cell", async () => {
    const { host } = mountGrid({ quickEntry: true, hideNullColumns: true });
    await settle();

    const draftRow = displayRows(host).at(-1);
    expect(draftRow).toBeDefined();
    const cells = visibleCells(draftRow!);
    await selectCell(cells[1]!);
    await paste(host, "a\tb\nc\td");

    const rows = pendingRows(host);
    expect(rows).toHaveLength(2);
    expect(visibleCellTexts(rows[0]!)).toEqual(["NULL", "a", "b"]);
    expect(visibleCellTexts(rows[1]!)).toEqual(["NULL", "c", "d"]);
  });

  it("keeps row-number paste priority and starts from the first visible column", async () => {
    const { host } = mountGrid({ hideNullColumns: true });
    await settle();
    for (let index = 0; index < 5; index++) await addBlankRow(host);

    const blankRows = pendingRows(host);
    expect(blankRows).toHaveLength(5);
    await selectRowNumber(blankRows[0]!);
    const clipboardRows = Array.from({ length: 10 }, (_, index) => `${index + 10}\t${index + 20}`).join("\n");
    await paste(host, clipboardRows);

    const rows = pendingRows(host);
    expect(rows).toHaveLength(10);
    expect(visibleCellTexts(rows[0]!)).toEqual(["10", "20", "NULL"]);
    expect(visibleCellTexts(rows.at(-1)!)).toEqual(["19", "29", "NULL"]);
  });

  it("keeps nonblank new rows on the ordinary bounded paste path", async () => {
    const { host } = mountGrid();
    await settle();
    await addBlankRow(host);

    let [row] = pendingRows(host);
    await selectCell(visibleCells(row!)[2]!);
    await paste(host, "occupied");
    [row] = pendingRows(host);
    await selectCell(visibleCells(row!)[2]!);
    await paste(host, "first\nsecond");
    await applyPastePreview();

    const rows = pendingRows(host);
    expect(rows).toHaveLength(1);
    expect(visibleCellTexts(rows[0]!)[2]).toBe("first");
  });

  it("does not expand a multi-row selection containing a nonblank new row", async () => {
    const { host } = mountGrid();
    await settle();
    for (let index = 0; index < 5; index++) await addBlankRow(host);

    let rows = pendingRows(host);
    await selectCell(visibleCells(rows[0]!)[2]!);
    await paste(host, "occupied");
    rows = pendingRows(host);
    await selectCell(visibleCells(rows[0]!)[2]!);
    await selectCell(visibleCells(rows[4]!)[2]!, { shiftKey: true });
    await paste(host, "1\n2\n3\n4\n5\n6\n7\n8\n9\n10");
    await applyPastePreview();

    rows = pendingRows(host);
    expect(rows).toHaveLength(5);
    expect(visibleCellTexts(rows.at(-1)!)[2]).toBe("5");
  });

  it.each([
    { format: "TSV", trigger: "native" as const, text: "first\tone\nsecond\ttwo\nthird\tthree\nfourth\tfour", firstValue: "first" },
    { format: "CSV", trigger: "shortcut" as const, text: '"first, field",one\r\nsecond,two\r\nthird,three\r\nfourth,four', firstValue: "first, field" },
  ])("previews updates and overflow before applying $format from an existing cell", async ({ text, firstValue, trigger }) => {
    const result = defaultResult();
    result.rows.push([2, null, "second seed", "second note"]);
    result.has_more = trigger === "native";
    const save = vi.fn<CustomSaveHandler["save"]>().mockResolvedValue(undefined);
    const { host } = mountGrid({ result, hideNullColumns: true, customSaveHandler: { save, supportsInsert: true }, pageLimit: 2 });
    await settle();

    const [row] = displayRows(host);
    await selectCell(visibleCells(row!)[1]!);
    await paste(host, text, trigger);

    expect(pastePreviewImpact()).toEqual([2, 2, 0]);
    expect(displayRows(host).map(visibleCellTexts)).toEqual([
      ["1", "seed-2", "seed-3"],
      ["2", "second seed", "second note"],
    ]);
    expect(save).not.toHaveBeenCalled();
    await applyPastePreview();

    expect(displayRows(host).map(visibleCellTexts)).toEqual([
      ["1", firstValue, "one"],
      ["2", "second", "two"],
      ["NULL", "third", "three"],
      ["NULL", "fourth", "four"],
    ]);
    expect(result.rows.map((row) => row[2])).toEqual(["seed-2", "second seed"]);
    expect(save).not.toHaveBeenCalled();

    gridRoot(host).dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ctrlKey: true, key: "s" }));
    await settle();

    expect(save).toHaveBeenCalledTimes(1);
    const changes = save.mock.calls[0]![0];
    expect(changes.dirtyRows.get(0)?.get(2)).toBe(firstValue);
    expect(changes.dirtyRows.get(1)?.get(2)).toBe("second");
    expect(changes.newRows).toEqual([
      [null, null, "third", "three"],
      [null, null, "fourth", "four"],
    ]);
  });

  it("discards the entire paste when the preview is cancelled", async () => {
    const { host } = mountGrid();
    await settle();
    await selectCell(visibleCells(displayRows(host)[0]!)[2]!);
    await paste(host, "updated\nappended");
    expect(pastePreviewImpact()).toEqual([1, 1, 0]);

    const cancel = [...pastePreview().querySelectorAll<HTMLButtonElement>("button")].find((button) => button.textContent?.trim() === i18n.global.t("common.cancel"));
    if (!cancel) throw new Error("Paste preview cancel button not found");
    cancel.click();
    await settle();

    expect(document.querySelector('[data-grid-paste-preview][data-state="open"]')).toBeNull();
    expect(displayRows(host).map(visibleCellTexts)).toEqual([["1", "NULL", "seed-2", "seed-3"]]);
  });

  it("appends every pasted row while preserving existing rows and pending inserts", async () => {
    const save = vi.fn<CustomSaveHandler["save"]>().mockResolvedValue(undefined);
    const { host } = mountGrid({ customSaveHandler: { save, supportsInsert: true } });
    await settle();
    await addBlankRow(host);
    await selectCell(visibleCells(pendingRows(host)[0]!)[2]!);
    await paste(host, "pending value");
    await addBlankRow(host);

    const originalRows = displayRows(host).map(visibleCellTexts);
    await selectCell(visibleCells(displayRows(host)[0]!)[2]!);
    await paste(host, "first\none more\nthird\nfourth");
    expect(pastePreviewImpact()).toEqual([3, 1, 0]);

    await choosePastePreviewOption("[data-grid-paste-mode]", "append");
    expect(pastePreviewImpact()).toEqual([0, 4, 0]);
    expect(displayRows(host).map(visibleCellTexts)).toEqual(originalRows);
    expect(save).not.toHaveBeenCalled();

    await applyPastePreview();
    expect(displayRows(host).map(visibleCellTexts)).toEqual([...originalRows, ["NULL", "NULL", "first", "NULL"], ["NULL", "NULL", "one more", "NULL"], ["NULL", "NULL", "third", "NULL"], ["NULL", "NULL", "fourth", "NULL"]]);
    expect(save).not.toHaveBeenCalled();
  });

  it("blocks a confirmed paste after the grid selection changes", async () => {
    const { host } = mountGrid();
    await settle();
    const [row] = displayRows(host);
    await selectCell(visibleCells(row!)[2]!);
    await paste(host, "updated\nappended");
    expect(pastePreviewImpact()).toEqual([1, 1, 0]);

    await selectCell(visibleCells(row!)[3]!);
    expect(pastePreview().querySelector('[role="alert"]')?.textContent).toContain(i18n.global.t("grid.pastePreview.selectionChanged"));
    expect(pastePreview().querySelector<HTMLButtonElement>("[data-grid-paste-preview-apply]")?.disabled).toBe(true);
    expect(displayRows(host).map(visibleCellTexts)).toEqual([["1", "NULL", "seed-2", "seed-3"]]);
  });

  it("opens Paste Special on a single ordinary value and waits for confirmation", async () => {
    const { host } = mountGrid();
    await settle();
    const [row] = displayRows(host);
    await openPasteSpecial(visibleCells(row!)[2]!, "Ada, Grace");

    expect(pastePreviewImpact()).toEqual([1, 0, 0]);
    expect(visibleCellTexts(displayRows(host)[0]!)[2]).toBe("seed-2");
    await applyPastePreview();
    expect(visibleCellTexts(displayRows(host)[0]!)[2]).toBe("Ada, Grace");
  });

  it("stages shuffled clipboard rows by primary key and skips missing and duplicate source keys", async () => {
    const result = defaultResult();
    result.rows.push([2, null, "second", "second note"], [3, null, "third", "third note"], [4, null, "fourth", "fourth note"]);
    const save = vi.fn<CustomSaveHandler["save"]>().mockResolvedValue(undefined);
    const { host } = mountGrid({ result, quickEntry: true, hideNullColumns: true, customSaveHandler: { save } });
    await settle();
    const originalValues = displayRows(host).map(visibleCellTexts);

    await openPasteSpecial(visibleCells(displayRows(host)[0]!)[2]!, "c2,c0\nthird changed,3\nmissing,20\nduplicate first,2\nduplicate second,2\nfirst changed,1\nfourth,4\ninvalid,not-a-number");
    await choosePastePreviewOption("[data-grid-paste-mode]", "match-key");
    await usePastePreviewHeaders();

    expect(pastePreviewMapping()).toEqual(["2", "0"]);
    expect(pastePreviewRowStatuses()).toEqual(["matched", "missing", "duplicate", "duplicate", "matched"]);
    const nextPreviewPage = pastePreview().querySelector<HTMLButtonElement>("[data-grid-paste-match-next]");
    if (!nextPreviewPage) throw new Error("Primary-key paste next preview page not found");
    nextPreviewPage.click();
    await settle();
    expect(pastePreviewRowStatuses()).toEqual(["unchanged", "invalid"]);
    expect(displayRows(host).map(visibleCellTexts)).toEqual(originalValues);
    expect(save).not.toHaveBeenCalled();

    await applyPastePreview();
    expect(displayRows(host).map(visibleCellTexts)).toEqual([
      ["1", "first changed", "seed-3"],
      ["2", "second", "second note"],
      ["3", "third changed", "third note"],
      ["4", "fourth", "fourth note"],
    ]);
    expect(result.rows.map((row) => row[2])).toEqual(["seed-2", "second", "third", "fourth"]);
    expect(save).not.toHaveBeenCalled();

    // A later quick-entry edit would auto-save the batch without the interlock.
    visibleCells(displayRows(host)[1]!)[2]!.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    await vi.waitFor(() => expect(host.querySelector(".cell-edit-input")).toBeTruthy());
    const editor = host.querySelector<HTMLInputElement | HTMLTextAreaElement>(".cell-edit-input");
    if (!editor) throw new Error("Quick-entry cell editor not found");
    editor.value = "second note edited";
    editor.dispatchEvent(new Event("input", { bubbles: true }));
    editor.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key: "Enter" }));
    await settle();
    expect(visibleCellTexts(displayRows(host)[1]!)[2]).toBe("second note edited");
    expect(save).not.toHaveBeenCalled();

    gridRoot(host).dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ctrlKey: true, key: "s" }));
    await settle();
    expect(save).toHaveBeenCalledTimes(1);
    const changes = save.mock.calls[0]![0];
    expect(changes.dirtyRows).toEqual(
      new Map([
        [0, new Map([[2, "first changed"]])],
        [1, new Map([[3, "second note edited"]])],
        [2, new Map([[2, "third changed"]])],
      ]),
    );
    expect(changes.newRows).toHaveLength(0);
  });

  it("matches loaded primary keys independently of the local column filter", async () => {
    const result = defaultResult();
    result.rows.push([2, null, "filtered row", "second note"]);
    result.local_column_filters = { "0": ["num:1"] };
    result.local_hidden_column_keys = uniqueDataGridColumnOrderKeys(result.columns).slice(0, 1);
    const save = vi.fn<CustomSaveHandler["save"]>().mockResolvedValue(undefined);
    const { host } = mountGrid({ result, tableName: "paste_target_with_hidden_key", hideNullColumns: true, customSaveHandler: { save } });
    await settle();
    expect(displayRows(host).map(visibleCellTexts)).toEqual([["seed-2", "seed-3"]]);

    await openPasteSpecial(visibleCells(displayRows(host)[0]!)[0]!, "c0,c2\n2,updated hidden row");
    await choosePastePreviewOption("[data-grid-paste-mode]", "match-key");
    await usePastePreviewHeaders();
    expect(pastePreviewMapping()).toEqual(["0", "2"]);
    expect(pastePreviewRowStatuses()).toEqual(["matched"]);

    await applyPastePreview();
    expect(displayRows(host).map(visibleCellTexts)).toEqual([["seed-2", "seed-3"]]);
    expect(save).not.toHaveBeenCalled();
    gridRoot(host).dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ctrlKey: true, key: "s" }));
    await settle();
    expect(save).toHaveBeenCalledTimes(1);
    expect(save.mock.calls[0]![0].dirtyRows).toEqual(new Map([[1, new Map([[2, "updated hidden row"]])]]));
  });

  it("opens append-only Paste Special from the Add Row menu in an empty table", async () => {
    const result = defaultResult();
    result.rows = [];
    const { host } = mountGrid({ result });
    await settle();
    const menu = [...host.querySelectorAll<HTMLButtonElement>('button[aria-haspopup="menu"]')].find((button) => button.getAttribute("aria-label") === i18n.global.t("grid.addRow"));
    if (!menu) throw new Error("Add Row dropdown not found");
    menu.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    await settle();
    const action = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((item) => item.textContent?.trim() === i18n.global.t("grid.pasteSpecial"));
    if (!action) throw new Error("Add Row Paste Special action not found");
    readTextFromClipboard.mockResolvedValueOnce("10\n11");
    action.click();
    await settle();

    expect(pastePreview().querySelector<HTMLSelectElement>("[data-grid-paste-mode]")?.value).toBe("append");
    expect(pastePreviewImpact()).toEqual([0, 2, 0]);
    expect(displayRows(host)).toHaveLength(0);

    await applyPastePreview();
    expect(displayRows(host).map((row) => visibleCellTexts(row)[0])).toEqual(["10", "11"]);
  });

  it("keeps empty strings, NULL and precision-sensitive text from an internal clipboard copy", async () => {
    const result = defaultResult();
    result.rows[0]![2] = null;
    const save = vi.fn<CustomSaveHandler["save"]>().mockResolvedValue(undefined);
    const { host } = mountGrid({ result, customSaveHandler: { save, supportsInsert: true } });
    await settle();
    await selectCell(visibleCells(displayRows(host)[0]!)[2]!);
    const text = '"",\n9007199254740993,"first\nsecond"';
    rememberDataGridClipboardCopy(text, [
      ["", null],
      ["9007199254740993", "first\nsecond"],
    ]);
    await paste(host, text);
    await applyPastePreview();

    gridRoot(host).dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ctrlKey: true, key: "s" }));
    await settle();
    const changes = save.mock.calls[0]?.[0];
    expect(changes?.dirtyRows.get(0)?.get(2)).toBe("");
    expect(changes?.dirtyRows.get(0)?.get(3)).toBeNull();
    expect(changes?.newRows).toEqual([[null, null, "9007199254740993", "first\nsecond"]]);
  });

  it("maps shuffled headers and previews hidden and read-only columns as skipped", async () => {
    const { host } = mountGrid({ hideNullColumns: true, readonlyColumnIndexes: [2] });
    await settle();
    await selectCell(visibleCells(displayRows(host)[0]!)[0]!);
    await paste(host, "c3,c2,hidden,c0\nupdated,readonly,hidden,10\nappended,readonly,hidden,11");

    const headerToggle = pastePreview().querySelector<HTMLInputElement>('input[type="checkbox"]');
    if (!headerToggle) throw new Error("Paste preview header checkbox not found");
    headerToggle.click();
    await settle();

    expect(pastePreviewImpact()).toEqual([1, 1, 4]);
    const mapping = [...pastePreview().querySelectorAll("[data-grid-paste-target]")].map((cell) => cell.getAttribute("data-grid-paste-target"));
    expect(mapping).toEqual(["c3", "", "", "c0"]);
    expect(displayRows(host).map(visibleCellTexts)).toEqual([["1", "seed-2", "seed-3"]]);

    await applyPastePreview();
    expect(displayRows(host).map(visibleCellTexts)).toEqual([
      ["10", "seed-2", "updated"],
      ["11", "NULL", "appended"],
    ]);
  });

  it("reassigns and resets header mappings without editing rows until confirmation", async () => {
    const { host } = mountGrid({ hideNullColumns: true });
    await settle();
    await selectCell(visibleCells(displayRows(host)[0]!)[0]!);
    await paste(host, "Import note,Other,c2\nupdated,scratch,matched\nappended,ignored,extra");
    const headerToggle = pastePreview().querySelector<HTMLInputElement>('input[type="checkbox"]');
    if (!headerToggle) throw new Error("Paste preview header checkbox not found");
    headerToggle.click();
    await settle();

    expect(pastePreviewMapping()).toEqual(["", "", "2"]);
    await choosePastePreviewOption('[data-grid-paste-map-column="0"]', "2");
    expect(pastePreviewMapping()).toEqual(["2", "", ""]);
    await choosePastePreviewOption('[data-grid-paste-map-column="1"]', "3");
    expect(pastePreviewMapping()).toEqual(["2", "3", ""]);
    await choosePastePreviewOption('[data-grid-paste-map-column="1"]', "");
    expect(pastePreviewMapping()).toEqual(["2", "", ""]);

    const reset = pastePreview().querySelector<HTMLButtonElement>("[data-grid-paste-reset-mapping]");
    if (!reset) throw new Error("Paste preview reset button not found");
    reset.click();
    await settle();
    expect(pastePreviewMapping()).toEqual(["", "", "2"]);

    await choosePastePreviewOption('[data-grid-paste-map-column="0"]', "3");
    expect(pastePreviewImpact()).toEqual([1, 1, 2]);
    expect(displayRows(host).map(visibleCellTexts)).toEqual([["1", "seed-2", "seed-3"]]);
    await applyPastePreview();
    expect(displayRows(host).map(visibleCellTexts)).toEqual([
      ["1", "matched", "updated"],
      ["NULL", "extra", "appended"],
    ]);
  });

  it("pastes CSV into a blank new row and appends the remaining rows", async () => {
    const { host } = mountGrid({ hideNullColumns: true });
    await settle();
    await addBlankRow(host);

    const [row] = pendingRows(host);
    await selectCell(visibleCells(row!)[1]!);
    await paste(host, '"a, b",note one\nc,note two');

    expect(pendingRows(host).map(visibleCellTexts)).toEqual([
      ["NULL", "a, b", "note one"],
      ["NULL", "c", "note two"],
    ]);
  });

  it("starts at the first visible column for a row number and appends past the quick-entry placeholder", async () => {
    const { host } = mountGrid({ quickEntry: true, hideNullColumns: true });
    await settle();

    const originalRows = displayRows(host);
    const originalValues = originalRows.map(visibleCellTexts);
    const [row, draft] = originalRows;
    expect(draft?.classList.contains("data-grid-row--draft")).toBe(true);
    await selectRowNumber(row!);
    await paste(host, "11\ta\tb\n22\tc\td");
    expect(pastePreviewImpact()).toEqual([1, 1, 0]);
    expect(displayRows(host).map(visibleCellTexts)).toEqual(originalValues);
    await applyPastePreview();

    expect(displayRows(host).map(visibleCellTexts)).toEqual([
      ["11", "a", "b"],
      ["22", "c", "d"],
    ]);

    gridRoot(host).dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ctrlKey: true, key: "z" }));
    await settle();
    expect(displayRows(host).map(visibleCellTexts)).toEqual(originalValues);
  });

  it("keeps updates but does not append when the save target cannot insert rows", async () => {
    const save = vi.fn<CustomSaveHandler["save"]>().mockResolvedValue(undefined);
    const { host } = mountGrid({ customSaveHandler: { save, supportsInsert: false } });
    await settle();

    const [row] = displayRows(host);
    await selectCell(visibleCells(row!)[2]!);
    await paste(host, "first\tone\nsecond\ttwo");
    expect(pastePreviewImpact()).toEqual([1, 0, 2]);
    expect(displayRows(host).map(visibleCellTexts)).toEqual([["1", "NULL", "seed-2", "seed-3"]]);
    await applyPastePreview();

    expect(displayRows(host).map(visibleCellTexts)).toEqual([["1", "NULL", "first", "one"]]);
    expect(save).not.toHaveBeenCalled();
  });

  it("does not append from a multi-cell range", async () => {
    const { host } = mountGrid();
    await settle();
    await addBlankRow(host);

    const [row] = pendingRows(host);
    const cells = visibleCells(row!);
    await selectCell(cells[1]!);
    await selectCell(cells[2]!, { shiftKey: true });
    await paste(host, "a\tb\nc\td");
    await applyPastePreview();

    const rows = pendingRows(host);
    expect(rows).toHaveLength(1);
    expect(visibleCellTexts(rows[0]!).slice(1, 3)).toEqual(["a", "b"]);
  });

  it("does not append from a column selection", async () => {
    const { host } = mountGrid();
    await settle();
    await addBlankRow(host);

    await selectColumnHeader(host, 2);
    await paste(host, "first\nsecond\nthird");
    await applyPastePreview();

    const rows = pendingRows(host);
    expect(rows).toHaveLength(1);
    expect(visibleCellTexts(rows[0]!)[2]).toBe("second");
  });

  it("does not append from a readonly cell", async () => {
    const { host } = mountGrid({ readonlyColumnIndexes: [2] });
    await settle();
    await addBlankRow(host);

    const [row] = pendingRows(host);
    await selectCell(visibleCells(row!)[2]!);
    await paste(host, "first\nsecond");

    const rows = pendingRows(host);
    expect(rows).toHaveLength(1);
    expect(visibleCellTexts(rows[0]!)[2]).toBe("NULL");
  });

  it("does not append an empty clipboard", async () => {
    const { host } = mountGrid();
    await settle();
    await addBlankRow(host);

    const [row] = pendingRows(host);
    await selectCell(visibleCells(row!)[2]!);
    await paste(host, "");

    expect(pendingRows(host)).toHaveLength(1);
  });

  it("preserves an ordinary string when a Mongo column selection is pasted and saved", async () => {
    const result: QueryResult = {
      columns: ["_id", "status"],
      rows: [
        ["1", "pending"],
        ["2", "queued"],
      ],
      affected_rows: 0,
      execution_time_ms: 0,
    };
    const originals = [
      { _id: "1", status: "pending" },
      { _id: "2", status: "queued" },
    ];
    const updates: Array<Record<string, unknown>> = [];
    const customSaveHandler: CustomSaveHandler = {
      supportsInsert: false,
      save: async ({ dirtyRows, columns }) => {
        for (const [rowIndex, changes] of dirtyRows) {
          updates.push(buildMongoUpdateDocument(changes, columns, originals[rowIndex]));
        }
      },
    };
    const { host } = mountGrid({ result, databaseType: "mongodb", customSaveHandler });
    await settle();
    await selectColumnHeader(host, 1);
    await paste(host, "Y");
    gridRoot(host).dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ctrlKey: true, key: "s" }));
    await settle();

    expect(updates).toEqual([{ $set: { status: "Y" } }, { $set: { status: "Y" } }]);
  });

  it("keeps JSON-looking plain text when a Mongo column paste reaches a missing field", async () => {
    const result: QueryResult = {
      columns: ["_id", "status"],
      rows: [
        ["1", null],
        ["2", null],
      ],
      affected_rows: 0,
      execution_time_ms: 0,
    };
    const originals = [{ _id: "1" }, { _id: "2" }];
    const updates: Array<Record<string, unknown>> = [];
    const customSaveHandler: CustomSaveHandler = {
      supportsInsert: false,
      save: async ({ dirtyRows, columns }) => {
        for (const [rowIndex, changes] of dirtyRows) {
          updates.push(buildMongoUpdateDocument(changes, columns, originals[rowIndex]));
        }
      },
    };
    const { host } = mountGrid({ result, databaseType: "mongodb", customSaveHandler });
    await settle();
    await selectColumnHeader(host, 1);
    await paste(host, "{plain text");
    gridRoot(host).dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ctrlKey: true, key: "s" }));
    await settle();

    expect(updates).toEqual([{ $set: { status: "{plain text" } }, { $set: { status: "{plain text" } }]);
  });
});

describe("DataGrid INSERT statement paste", () => {
  it("fills a blank new row from a pasted INSERT statement aligned by column names", async () => {
    const { host } = mountGrid();
    await settle();
    await addBlankRow(host);

    const blankRows = pendingRows(host);
    expect(blankRows).toHaveLength(1);
    // Row-number selection marks the blank new row as the append target, so
    // the INSERT values are aligned by column names instead of positions.
    await selectRowNumber(blankRows[0]!);
    // Column names in a scrambled order: c0 is the first visible column but
    // receives 42 through name alignment, not position.
    await paste(host, "INSERT INTO paste_target (c2, c0, hidden) VALUES ('from-insert', 42, 'h-val')");

    const rows = pendingRows(host);
    expect(rows).toHaveLength(1);
    const cells = visibleCellTexts(rows[0]!);
    expect(cells[0]).toBe("42");
    expect(cells[1]).toBe("h-val");
    expect(cells[2]).toBe("from-insert");
  });

  it("appends one row per statement when pasting multiple INSERT statements", async () => {
    const { host } = mountGrid();
    await settle();
    await addBlankRow(host);

    const blankRows = pendingRows(host);
    await selectCell(visibleCells(blankRows[0]!)[0]!);
    await paste(host, "INSERT INTO paste_target (c0, c2) VALUES (1, 'a');\nINSERT INTO paste_target (c0, c2) VALUES (2, 'b');");

    const rows = pendingRows(host);
    expect(rows).toHaveLength(2);
    expect(visibleCellTexts(rows[0]!)[0]).toBe("1");
    expect(visibleCellTexts(rows[0]!)[2]).toBe("a");
    expect(visibleCellTexts(rows[1]!)[0]).toBe("2");
    expect(visibleCellTexts(rows[1]!)[2]).toBe("b");
  });

  it("pastes parsed values without adding rows when the starting cell already exists", async () => {
    const { host } = mountGrid();
    await settle();

    const [row] = displayRows(host);
    await selectCell(visibleCells(row!)[2]!);
    await paste(host, "INSERT INTO paste_target (c2, c3) VALUES ('first', 'one'), ('second', 'two');");

    expect(displayRows(host).map(visibleCellTexts)).toEqual([["1", "NULL", "first", "one"]]);
  });
});

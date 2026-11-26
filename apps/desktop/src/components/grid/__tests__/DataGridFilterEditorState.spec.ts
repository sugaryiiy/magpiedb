// @vitest-environment happy-dom

import { createApp, defineComponent, h, markRaw, nextTick, ref, type App, type PropType } from "vue";
import { createPinia, setActivePinia } from "pinia";
import { afterEach, describe, expect, it, vi } from "vitest";
import i18n from "@/i18n";
import type { DataGridFilterEditorView } from "@/stores/settingsStore";
import type { QueryResult } from "@/types/database";
import { TooltipProvider } from "@/components/ui/tooltip";
import { clearDataGridStructuredFilterStates } from "@/lib/dataGrid/dataGridFilterBuilderPersistence";

const backendMocks = vi.hoisted(() => ({
  buildTableSelectSql: vi.fn(async ({ tableName, whereInput, orderBy }: { tableName: string; whereInput?: string; orderBy?: string }) => `SELECT * FROM ${tableName}${whereInput ? ` WHERE ${whereInput}` : ""}${orderBy ? ` ORDER BY ${orderBy}` : ""}`),
  loadEditorSettings: vi.fn().mockResolvedValue({}),
  saveEditorSettings: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/lib/backend/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/backend/api")>();
  return {
    ...actual,
    buildTableSelectSql: backendMocks.buildTableSelectSql,
    loadEditorSettings: backendMocks.loadEditorSettings,
    saveEditorSettings: backendMocks.saveEditorSettings,
  };
});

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
      renderedColumnWidths: ref([120]),
      totalWidth: ref(120),
      columnVars: ref({ "--total-w": "120px" }),
      getIsResizing: () => false,
    }),
  };
});

import DataGrid from "../DataGrid.vue";
import { useSettingsStore } from "@/stores/settingsStore";

const mountedApps: Array<{ app: App; host: HTMLElement }> = [];

function panelSelector(view: DataGridFilterEditorView): string {
  return view === "conditions" ? "[data-grid-filter-workbench]" : "[data-grid-text-filter-workbench]";
}

function filterToggle(host: HTMLElement): HTMLButtonElement {
  const toggle = host.querySelector<HTMLButtonElement>('button[aria-label="Filter"][aria-expanded]');
  if (!toggle) throw new Error("Filter editor toggle not found");
  return toggle;
}

function sortPanelSelector(view: DataGridFilterEditorView): string {
  return view === "conditions" ? "[data-grid-sort-workbench]" : "[data-grid-text-sort-workbench]";
}

function sortToggle(host: HTMLElement): HTMLButtonElement {
  const toggle = host.querySelector<HTMLButtonElement>('button[aria-label="Sort"][aria-expanded]');
  if (!toggle) throw new Error("Sort editor toggle not found");
  return toggle;
}

function applyButton(host: HTMLElement, view: DataGridFilterEditorView): HTMLButtonElement {
  const panel = host.querySelector(panelSelector(view));
  const button = [...(panel?.querySelectorAll<HTMLButtonElement>("button") ?? [])].find((candidate) => candidate.textContent?.trim() === "Apply Filter");
  if (!button) throw new Error("Filter editor apply button not found");
  return button;
}

function mountGrid(view: DataGridFilterEditorView, keepExpanded: boolean, overrides: Partial<InstanceType<typeof DataGrid>["$props"]> = {}) {
  const pinia = createPinia();
  setActivePinia(pinia);
  const settingsStore = useSettingsStore();
  settingsStore.updateEditorSettings({
    dataGridRenderMode: "canvas",
    dataGridFilterEditorView: view,
    dataGridKeepFilterEditorExpanded: keepExpanded,
  });
  const result = markRaw<QueryResult>({
    columns: ["id"],
    rows: [[1]],
    affected_rows: 0,
    execution_time_ms: 0,
  });
  const onExecuteSql = vi.fn().mockResolvedValue(undefined);
  const grid = ref<InstanceType<typeof DataGrid>>();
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
                ref: grid,
                result,
                databaseType: "mysql",
                context: "table-data",
                tableMeta: {
                  tableName: "items",
                  columns: [{ name: "id", data_type: "int" }],
                  primaryKeys: ["id"],
                },
                onExecuteSql,
                ...overrides,
              }),
          },
        );
    },
  });
  const app = createApp(Root);
  app.use(pinia);
  app.use(i18n);
  app.mount(host);
  mountedApps.push({ app, host });
  return { host, onExecuteSql, grid };
}

async function settle() {
  await nextTick();
  await Promise.resolve();
  await nextTick();
}

afterEach(() => {
  for (const { app, host } of mountedApps.splice(0)) {
    app.unmount();
    host.remove();
  }
  clearDataGridStructuredFilterStates();
});

describe.each(["conditions", "text"] as const)("DataGrid %s filter editor state", (view) => {
  it("keeps a manually opened editor open after apply and still allows manual close", async () => {
    const { host, onExecuteSql } = mountGrid(view, false);
    await settle();

    expect(host.querySelector(panelSelector(view))).toBeNull();
    filterToggle(host).click();
    await settle();
    expect(host.querySelector(panelSelector(view))).not.toBeNull();

    applyButton(host, view).click();
    await vi.waitFor(() => expect(onExecuteSql).toHaveBeenCalledOnce());
    expect(host.querySelector(panelSelector(view))).not.toBeNull();

    filterToggle(host).click();
    await settle();
    expect(host.querySelector(panelSelector(view))).toBeNull();
  });

  it("uses the persisted expansion preference only as the initial state", async () => {
    const { host } = mountGrid(view, true);
    await settle();

    expect(host.querySelector(panelSelector(view))).not.toBeNull();
    expect(filterToggle(host).getAttribute("aria-expanded")).toBe("true");

    filterToggle(host).click();
    await settle();
    expect(host.querySelector(panelSelector(view))).toBeNull();

    filterToggle(host).click();
    await settle();
    expect(host.querySelector(panelSelector(view))).not.toBeNull();
  });

  it("opens the matching sort workbench and keeps it mutually exclusive with the filter workbench", async () => {
    const { host } = mountGrid(view, true);
    await settle();

    expect(host.querySelector(panelSelector(view))).not.toBeNull();
    expect(host.querySelector(sortPanelSelector(view))).toBeNull();

    sortToggle(host).click();
    await settle();
    expect(host.querySelector(panelSelector(view))).toBeNull();
    expect(host.querySelector(sortPanelSelector(view))).not.toBeNull();
    expect(sortToggle(host).getAttribute("aria-expanded")).toBe("true");

    filterToggle(host).click();
    await settle();
    expect(host.querySelector(sortPanelSelector(view))).toBeNull();
    expect(host.querySelector(panelSelector(view))).not.toBeNull();
  });
});

describe("DataGrid quick filter editor state", () => {
  it("continues to close its popover after apply", async () => {
    const { host, onExecuteSql } = mountGrid("quick", true);
    await settle();

    const toggle = filterToggle(host);
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    toggle.click();
    await settle();
    expect(toggle.getAttribute("aria-expanded")).toBe("true");

    const apply = [...document.querySelectorAll<HTMLButtonElement>("button")].find((candidate) => candidate.textContent?.trim() === "Apply Filter");
    if (!apply) throw new Error("Quick filter apply button not found");
    apply.click();
    await vi.waitFor(() => expect(onExecuteSql).toHaveBeenCalledOnce());
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
  });
});

function savedViewControl(root: ParentNode, selector: string) {
  const control = root.querySelector<HTMLElement>(selector);
  if (!control) throw new Error(`Saved view control not found: ${selector}`);
  return control;
}

async function openSavedViews(host: HTMLElement) {
  savedViewControl(host, "[data-grid-saved-views]").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
  await settle();
}

function conditionEditor(host: HTMLElement, condition: "WHERE" | "ORDER BY") {
  const input = host.querySelector<HTMLTextAreaElement>(`textarea[aria-label="${condition}"]`);
  if (!input) throw new Error(`Condition editor not found: ${condition}`);
  return input;
}

function enterValue(input: HTMLInputElement | HTMLTextAreaElement, value: string) {
  input.value = value;
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

describe("DataGrid saved views", () => {
  it("restores a named view's filter, order, and visible columns with one query", async () => {
    const { host, onExecuteSql, grid } = mountGrid("text", false, {
      connectionId: "saved-view-test-connection",
      database: "view_test_db",
      editable: true,
      tableMeta: {
        database: "view_test_db",
        schema: "main",
        tableName: "saved_view_items",
        columns: [
          { name: "id", data_type: "int" },
          { name: "status", data_type: "text" },
          { name: "note", data_type: "text" },
        ],
        primaryKeys: ["id"],
      },
      result: markRaw<QueryResult>({ columns: ["id", "status", "note"], rows: [[1, "failed", "timeout"]], affected_rows: 0, execution_time_ms: 0 }),
    });
    await settle();

    const where = conditionEditor(host, "WHERE");
    const orderBy = conditionEditor(host, "ORDER BY");
    enterValue(where, "status = 'failed'");
    enterValue(orderBy, "id DESC");
    await settle();
    orderBy.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    await vi.waitFor(() => expect(onExecuteSql).toHaveBeenCalledOnce());

    grid.value!.toggleColumnVisibility(1);
    grid.value!.moveDisplayableColumn(2, 0);
    await settle();
    expect(grid.value!.orderedColumnLayoutOptions.filter((column) => column.visible).map((column) => column.column)).toEqual(["note", "id"]);

    await openSavedViews(host);
    savedViewControl(document, "[data-grid-saved-view-create]").click();
    await settle();
    const name = document.querySelector<HTMLInputElement>("[data-grid-saved-view-name]");
    if (!name) throw new Error("Saved view name input not found");
    enterValue(name, "Failed items");
    await settle();
    savedViewControl(document, "[data-grid-saved-view-confirm]").click();
    await settle();

    enterValue(where, "id > 0");
    enterValue(orderBy, "status ASC");
    grid.value!.showAllColumns();
    grid.value!.resetColumnOrder();
    await settle();
    expect(grid.value!.orderedColumnLayoutOptions.filter((column) => column.visible).map((column) => column.column)).toEqual(["id", "status", "note"]);
    onExecuteSql.mockClear();

    await openSavedViews(host);
    const savedView = savedViewControl(document, "[data-grid-saved-view-apply]");
    expect(savedView.textContent).toContain("Failed items");
    savedView.click();

    await vi.waitFor(() => expect(onExecuteSql).toHaveBeenCalledOnce());
    expect(onExecuteSql.mock.calls[0]?.[0]).toBe("SELECT * FROM saved_view_items WHERE status = 'failed' ORDER BY id DESC");
    await settle();
    expect(where.value).toBe("status = 'failed'");
    expect(orderBy.value).toBe("id DESC");
    expect(grid.value!.orderedColumnLayoutOptions.filter((column) => column.visible).map((column) => column.column)).toEqual(["note", "id"]);

    savedViewControl(host, '[data-toolbar-action="addRow"]').click();
    await settle();
    expect(host.textContent).toContain(i18n.global.t("grid.pendingChanges", { count: 1 }));
    onExecuteSql.mockClear();
    await openSavedViews(host);
    savedViewControl(document, "[data-grid-saved-view-apply]").click();
    await settle();
    expect(onExecuteSql).not.toHaveBeenCalled();
    expect(host.textContent).toContain(i18n.global.t("grid.pendingChanges", { count: 1 }));
  });
});

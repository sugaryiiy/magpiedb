import { ref } from "vue";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dataGridSavedViewScopeKey, useDataGridSavedViews, type DataGridSavedViewScope, type DataGridSavedViewSnapshot } from "@/lib/dataGrid/dataGridSavedViewStorage";

const scope: DataGridSavedViewScope = { connectionId: "local", database: "sales", catalog: "west", schema: "public", table: "orders" };

function snapshot(): DataGridSavedViewSnapshot {
  return {
    where: "state = 'open'",
    orderBy: "created DESC",
    columns: { orderKeys: ["state", "created", "notes"], hiddenKeys: ["notes"] },
    filterRules: [{ id: "status", columnName: "state", mode: "equals", rawValue: "open", rawEndValue: "", conjunction: "AND" }],
    appliedWhere: "state = 'open'",
    sortRules: [{ id: "created-desc", columnName: "created", direction: "desc" }],
    appliedOrderBy: "created DESC",
    serverColumnFilters: { delivery: { condition: "delivery IS NULL", keys: ["__dbx_null__"], labels: ["NULL"] } },
    localColumnFilters: { state: ["str:open"] },
    localSort: { columnKey: "created", direction: "desc" },
  };
}

describe("saved data grid view storage", () => {
  const storage = new Map<string, string>();

  beforeEach(() => {
    storage.clear();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("persists a full snapshot and shares create, update, rename and delete across grids", () => {
    const first = useDataGridSavedViews(scope);
    const second = useDataGridSavedViews(scope);
    expect(second.views.value).toEqual([]);

    const input = ref(snapshot());
    const open = first.create(" Open orders ", input.value)!;
    const all = first.create("All orders", { ...snapshot(), where: "" })!;
    input.value.columns.hiddenKeys.push("created");
    input.value.serverColumnFilters!.delivery!.keys.push("str:applied later");
    expect(second.views.value.map((view) => view.name)).toEqual(["Open orders", "All orders"]);
    expect(second.views.value[0]?.snapshot).toEqual(snapshot());

    expect(second.rename(open.id, "Pending")).toBe(true);
    expect(first.update(all.id, { ...snapshot(), orderBy: "id ASC" })).toBe(true);
    expect(useDataGridSavedViews(scope).views.value.map((view) => [view.name, view.snapshot.orderBy])).toEqual([
      ["Pending", "created DESC"],
      ["All orders", "id ASC"],
    ]);
    expect(first.remove(open.id)).toBe(true);
    expect(second.views.value.map((view) => view.id)).toEqual([all.id]);
  });

  it("isolates all table identifiers and follows a changing table scope", () => {
    const current = ref<DataGridSavedViewScope | null>(scope);
    const grid = useDataGridSavedViews(current);
    grid.create("Shared name", snapshot());

    for (const part of ["connectionId", "database", "catalog", "schema", "table"] as const) {
      current.value = { ...scope, [part]: "different" };
      expect(grid.views.value).toEqual([]);
      expect(grid.create("Shared name", snapshot())).toBeDefined();
    }

    current.value = scope;
    expect(grid.views.value).toHaveLength(1);
    current.value = null;
    expect(grid.views.value).toEqual([]);
    expect(grid.create("No table", snapshot())).toBeUndefined();
  });

  it("rejects duplicate and invalid names while allowing a case-only rename", () => {
    const grid = useDataGridSavedViews(scope);
    const existing = grid.create("Open", snapshot())!;
    const other = grid.create("Closed", snapshot())!;

    expect(grid.create(" open ", snapshot())).toBeUndefined();
    expect(grid.create("   ", snapshot())).toBeUndefined();
    expect(grid.create("a".repeat(81), snapshot())).toBeUndefined();
    expect(grid.rename(other.id, "OPEN")).toBe(false);
    expect(grid.rename(existing.id, "OPEN")).toBe(true);
    expect(grid.views.value.map((view) => view.name)).toEqual(["OPEN", "Closed"]);
  });

  it("loads other valid views when a saved entry is malformed", () => {
    const valid = { id: "good", name: "Good", snapshot: snapshot() };
    const invalid = { id: "bad", name: "Bad", snapshot: { ...snapshot(), columns: { orderKeys: [1], hiddenKeys: [] } } };
    localStorage.setItem(`dbx-data-grid-saved-views:${dataGridSavedViewScopeKey(scope)}`, JSON.stringify({ version: 1, views: [invalid, valid] }));

    expect(useDataGridSavedViews(scope).views.value).toEqual([valid]);
  });

  it("does not add an unsaved view when storage is unavailable", () => {
    vi.stubGlobal("localStorage", undefined);
    const grid = useDataGridSavedViews(scope);

    expect(grid.create("Unavailable", snapshot())).toBeUndefined();
    expect(grid.views.value).toEqual([]);
  });
});

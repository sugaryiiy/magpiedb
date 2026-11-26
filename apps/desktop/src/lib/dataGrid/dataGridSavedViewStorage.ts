import { computed, shallowRef, toValue, type MaybeRefOrGetter } from "vue";
import type { DataGridStructuredFilterRule } from "@/composables/useDataGridFilterBuilder";
import type { DataGridStructuredSortRule } from "@/composables/useDataGridSortBuilder";
import { safeLocalStorageGet, safeLocalStorageSet } from "@/lib/backend/safeStorage";
import { uuid } from "@/lib/common/utils";
import type { DataGridColumnLayout } from "./dataGridColumnLayoutStorage";
import { sanitizeDataGridServerColumnFilter, sanitizeDataGridStructuredFilterRule, type DataGridCachedServerColumnFilter } from "./dataGridFilterBuilderPersistence";
import type { DataGridSortDirection } from "./dataGridSort";

const STORAGE_PREFIX = "dbx-data-grid-saved-views:";
const STORAGE_VERSION = 1;
const storageRevision = shallowRef(0);

export const DATA_GRID_SAVED_VIEW_NAME_LIMIT = 80;

export interface DataGridSavedViewScope {
  connectionId: string;
  database?: string;
  catalog?: string;
  schema?: string;
  table: string;
}

export interface DataGridSavedViewSnapshot {
  where: string;
  orderBy: string;
  columns: DataGridColumnLayout;
  filterRules?: DataGridStructuredFilterRule[];
  appliedWhere?: string;
  sortRules?: DataGridStructuredSortRule[];
  appliedOrderBy?: string;
  serverColumnFilters?: Record<string, DataGridCachedServerColumnFilter>;
  localColumnFilters?: Record<string, string[]>;
  localSort?: { columnKey: string; direction: DataGridSortDirection };
}

export interface DataGridSavedView {
  id: string;
  name: string;
  snapshot: DataGridSavedViewSnapshot;
}

export interface DataGridSavedViewExecutionOptions {
  localSort?: { column: string; direction: DataGridSortDirection };
}

// Writes to localStorage in this window do not fire a storage event here.
if (typeof window !== "undefined") {
  window.addEventListener("storage", (event) => {
    if (event.key === null || event.key.startsWith(STORAGE_PREFIX)) storageRevision.value++;
  });
}

export function dataGridSavedViewScopeKey(scope: DataGridSavedViewScope): string {
  return JSON.stringify([scope.connectionId, scope.database ?? "", scope.catalog ?? "", scope.schema ?? "", scope.table]);
}

export function dataGridSavedViewNameKey(name: string): string {
  return name.trim().toLowerCase();
}

function validName(name: string): boolean {
  return name.length > 0 && name.length <= DATA_GRID_SAVED_VIEW_NAME_LIMIT;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function readStringList(value: unknown): string[] | undefined {
  if (Array.isArray(value) && value.every((item): item is string => typeof item === "string")) return [...new Set(value)];
}

function readSortDirection(value: unknown): value is DataGridSortDirection {
  return value === "asc" || value === "desc";
}

function readSortRule(value: unknown): DataGridStructuredSortRule | undefined {
  if (!isRecord(value) || typeof value.id !== "string" || typeof value.columnName !== "string" || !readSortDirection(value.direction)) return;
  return { id: value.id, columnName: value.columnName, direction: value.direction, ...(value.disabled === true ? { disabled: true } : {}) };
}

function readLocalSort(value: unknown): DataGridSavedViewSnapshot["localSort"] {
  if (!isRecord(value) || typeof value.columnKey !== "string" || !readSortDirection(value.direction)) return;
  return { columnKey: value.columnKey, direction: value.direction };
}

function readRules<T>(value: unknown, readRule: (item: unknown) => T | undefined): T[] | undefined {
  if (!Array.isArray(value)) return;
  return value.map(readRule).filter((item): item is T => item !== undefined);
}

function readColumnMap<T>(value: unknown, readFilter: (item: unknown) => T | undefined): Record<string, T> | undefined {
  if (!isRecord(value)) return;
  return Object.fromEntries(
    Object.entries(value).flatMap(([key, item]) => {
      const filter = readFilter(item);
      return filter === undefined ? [] : [[key, filter]];
    }),
  );
}

function readSnapshot(value: unknown): DataGridSavedViewSnapshot | undefined {
  if (!isRecord(value) || typeof value.where !== "string" || typeof value.orderBy !== "string" || !isRecord(value.columns)) return;
  const orderKeys = readStringList(value.columns.orderKeys);
  const hiddenKeys = readStringList(value.columns.hiddenKeys);
  if (!orderKeys || !hiddenKeys) return;
  return {
    where: value.where,
    orderBy: value.orderBy,
    columns: { orderKeys, hiddenKeys },
    filterRules: readRules(value.filterRules, sanitizeDataGridStructuredFilterRule),
    appliedWhere: typeof value.appliedWhere === "string" ? value.appliedWhere : undefined,
    sortRules: readRules(value.sortRules, readSortRule),
    appliedOrderBy: typeof value.appliedOrderBy === "string" ? value.appliedOrderBy : undefined,
    serverColumnFilters: readColumnMap(value.serverColumnFilters, sanitizeDataGridServerColumnFilter),
    localColumnFilters: readColumnMap(value.localColumnFilters, readStringList),
    localSort: readLocalSort(value.localSort),
  };
}

function readViews(key: string): DataGridSavedView[] {
  const raw = safeLocalStorageGet(key);
  if (!raw) return [];
  try {
    const item: unknown = JSON.parse(raw);
    if (!isRecord(item) || item.version !== STORAGE_VERSION || !Array.isArray(item.views)) return [];
    const views: DataGridSavedView[] = [];
    const ids = new Set<string>();
    const names = new Set<string>();
    for (const view of item.views) {
      if (!isRecord(view) || typeof view.id !== "string" || !view.id || ids.has(view.id) || typeof view.name !== "string") continue;
      const name = view.name.trim();
      const nameKey = dataGridSavedViewNameKey(name);
      if (!validName(name) || names.has(nameKey)) continue;
      const snapshot = readSnapshot(view.snapshot);
      if (!snapshot) continue;
      views.push({ id: view.id, name, snapshot });
      ids.add(view.id);
      names.add(nameKey);
    }
    return views;
  } catch {
    return [];
  }
}

function writeViews(key: string, views: DataGridSavedView[]): boolean {
  if (!safeLocalStorageSet(key, JSON.stringify({ version: STORAGE_VERSION, views }))) return false;
  storageRevision.value++;
  return true;
}

function canUseName(views: readonly DataGridSavedView[], name: string, exceptId?: string): boolean {
  if (!validName(name)) return false;
  const key = dataGridSavedViewNameKey(name);
  return !views.some((view) => view.id !== exceptId && dataGridSavedViewNameKey(view.name) === key);
}

export function useDataGridSavedViews(scope: MaybeRefOrGetter<DataGridSavedViewScope | null>) {
  const storageKey = computed(() => {
    const current = toValue(scope);
    return current?.connectionId && current.table ? STORAGE_PREFIX + dataGridSavedViewScopeKey(current) : null;
  });
  const views = computed<readonly DataGridSavedView[]>(() => {
    // Read through storage to keep other grids on this table in sync.
    void storageRevision.value;
    const key = storageKey.value;
    return key ? readViews(key) : [];
  });

  function create(name: string, snapshot: DataGridSavedViewSnapshot): DataGridSavedView | undefined {
    const key = storageKey.value;
    if (!key) return;
    const existing = readViews(key);
    const trimmed = name.trim();
    if (!canUseName(existing, trimmed)) return;
    const data = readSnapshot(snapshot);
    if (!data) return;
    const view = { id: uuid(), name: trimmed, snapshot: data };
    return writeViews(key, [...existing, view]) ? view : undefined;
  }

  function update(id: string, snapshot: DataGridSavedViewSnapshot): boolean {
    const key = storageKey.value;
    if (!key) return false;
    const existing = readViews(key);
    const index = existing.findIndex((view) => view.id === id);
    const data = readSnapshot(snapshot);
    if (index < 0 || !data) return false;
    existing[index] = { ...existing[index]!, snapshot: data };
    return writeViews(key, existing);
  }

  function rename(id: string, name: string): boolean {
    const key = storageKey.value;
    if (!key) return false;
    const existing = readViews(key);
    const index = existing.findIndex((view) => view.id === id);
    const trimmed = name.trim();
    if (index < 0 || !canUseName(existing, trimmed, id)) return false;
    existing[index] = { ...existing[index]!, name: trimmed };
    return writeViews(key, existing);
  }

  function remove(id: string): boolean {
    const key = storageKey.value;
    if (!key) return false;
    const existing = readViews(key);
    const remaining = existing.filter((view) => view.id !== id);
    return remaining.length < existing.length && writeViews(key, remaining);
  }

  return { views, create, update, rename, remove };
}

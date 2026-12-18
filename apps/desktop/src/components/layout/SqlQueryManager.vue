<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from "vue";
import { useLocalStorage } from "@vueuse/core";
import { ArrowUpRight, Database, SquareTerminal, Plus, Pin, Search, X } from "@lucide/vue";
import { useI18n } from "vue-i18n";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { rankSavedSqlHistory } from "@/lib/savedSql/savedSqlHistory";
import { useConnectionStore } from "@/stores/connectionStore";
import { useQueryStore } from "@/stores/queryStore";
import { useSavedSqlStore } from "@/stores/savedSqlStore";
import type { SavedSqlExecutionTarget } from "@/lib/savedSql/savedSqlExecutionTarget";
import { quickConnectionOpenTarget } from "@/lib/connection/connectionOpenTarget";
import { supportsConnectionQueryActions } from "@/lib/database/databaseFeatureSupport";
import { effectiveDatabaseTypeForConnection } from "@/lib/database/jdbcDialect";
import { resolveNewQueryTarget } from "@/lib/sql/newQueryContext";
import { ensureSqlExtension, stripSqlExtension } from "@/lib/savedSql/savedSqlFileName";
import { savedSqlErrorMessage } from "@/lib/savedSql/savedSqlErrors";
import type { QueryTab, SavedSqlFile } from "@/types/database";
import SqlQueryStatements from "./SqlQueryStatements.vue";

const emit = defineEmits<{ close: [] }>();
const { t } = useI18n();
const library = useSavedSqlStore();
const connections = useConnectionStore();
const queries = useQueryStore();
const search = ref("");
const keyword = computed(() => search.value.trim().toLowerCase());
const connectionId = ref<string | null>(null);
const active = queries.tabs.find((tab) => tab.id === queries.activeTabId);
const selectedId = ref(active?.savedSqlId ?? active?.id);
const pinned = useLocalStorage("dbx-query-console-pins", new Set<string>());
const fileList = ref<HTMLElement>();
const searchInput = ref<HTMLInputElement>();

const names = computed(() => new Map(connections.connections.map((conn) => [conn.id, conn.name])));
function connectionName(id: string) {
  return id ? names.value.get(id) || t("sqlLibrary.deletedConnection") : t("sqlLibrary.unassociated");
}
function targetLabel(target: SavedSqlExecutionTarget) {
  return [connectionName(target.connectionId), target.catalog, target.database, target.schema].filter(Boolean).join(" / ");
}
const availableConnections = computed(() => connections.connections.filter((conn) => quickConnectionOpenTarget(conn).kind === "query" && supportsConnectionQueryActions(effectiveDatabaseTypeForConnection(conn) ?? conn.db_type)));
const creating = ref(false);
const saving = ref(false);
const newName = ref("");
const newConnection = ref("");
const createError = ref("");
const nameInput = ref<HTMLInputElement>();

async function startCreate() {
  newConnection.value = [connectionId.value, active?.connectionId, connections.activeConnectionId, availableConnections.value[0]?.id].find((id) => availableConnections.value.some((conn) => conn.id === id)) ?? "";
  newName.value = "";
  createError.value = "";
  creating.value = true;
  await nextTick();
  nameInput.value?.focus();
}

async function createConsole() {
  const target = resolveNewQueryTarget({ activeTab: active?.connectionId === newConnection.value ? active : undefined, connections: availableConnections.value.filter((conn) => conn.id === newConnection.value) });
  if (!target || saving.value || !stripSqlExtension(newName.value.trim()).trim()) return;
  saving.value = true;
  try {
    const file = await library.saveFile({
      queryConsole: true,
      connectionId: target.connectionId,
      database: target.database,
      catalog: target.catalog,
      schema: target.schema,
      name: ensureSqlExtension(newName.value),
      sql: "",
    });
    emit("close");
    await nextTick();
    queries.openSavedSql(file, { targetMode: "saved" });
    connections.activeConnectionId = file.connectionId;
  } catch (error) {
    createError.value = savedSqlErrorMessage(error, t);
  } finally {
    saving.value = false;
  }
}

function consoleEntry(source: { file: SavedSqlFile; tab?: QueryTab } | { file?: undefined; tab: QueryTab }) {
  const { file, tab } = source;
  const target = source.file ? (source.tab ?? source.file) : source.tab;
  const id = file?.id ?? target.id;
  return {
    id,
    file,
    tab,
    name: file ? stripSqlExtension(file.name) : source.tab.title,
    target: targetLabel(target),
    connectionId: target.connectionId,
    sql: target.sql,
    loaded: !!tab || file?.sqlLoaded !== false,
    pinned: pinned.value.has(id),
  };
}

const entries = computed(() => {
  const tabs = queries.tabs.filter((tab) => tab.mode === "query" && !tab.externalSqlPath && !tab.sourceView && !tab.objectSource);
  const drafts = tabs.filter((tab) => !tab.savedSqlId && tab.queryConsole).map((tab) => consoleEntry({ tab }));
  const opened = new Map(tabs.filter((tab) => tab.savedSqlId && (tab.sql || tab.originalSql !== undefined)).map((tab) => [tab.savedSqlId, tab]));
  const saved = rankSavedSqlHistory(library.files.filter((file) => file.queryConsole === true)).map((file) => consoleEntry({ file, tab: opened.get(file.id) }));
  return [...drafts, ...saved].sort((a, b) => Number(b.pinned) - Number(a.pinned));
});

const connectionLabels = computed(() => {
  const ids = new Set(entries.value.map((entry) => entry.connectionId));
  return [...ids].map((id) => [id, connectionName(id)] as const).sort((a, b) => a[1].localeCompare(b[1]));
});

const visible = computed(() =>
  entries.value.filter((entry) => {
    if (connectionId.value !== null && entry.connectionId !== connectionId.value) return false;
    const term = keyword.value;
    return !term || [entry.name, entry.target, entry.sql].some((text) => text.toLowerCase().includes(term));
  }),
);
const current = computed(() => visible.value.find((entry) => entry.id === selectedId.value) ?? visible.value[0]);
const openTarget = computed(() => current.value?.tab ?? (current.value?.file && queries.savedSqlOpenTarget(current.value.file)));
const loading = ref(false);
const searching = ref(false);
const incomplete = computed(() => !!keyword.value && !searching.value && entries.value.some((entry) => !entry.loaded));

async function loadSearchContent() {
  if (searching.value) return;
  searching.value = true;
  try {
    await Promise.allSettled(entries.value.filter((entry) => !entry.loaded).map((entry) => loadContent(entry.id)));
  } finally {
    searching.value = false;
  }
}

watch(
  () => !!keyword.value && entries.value.length > 0,
  (active) => {
    if (active) void loadSearchContent();
  },
);

// Limit full-text search to consoles, including when library contents are lazy.
const pending = new Map<string, Promise<SavedSqlFile | undefined>>();
function loadContent(id: string) {
  const existing = pending.get(id);
  if (existing) return existing;
  const request = library.ensureFileContent(id).finally(() => pending.delete(id));
  pending.set(id, request);
  return request;
}

let preview: Promise<unknown> | undefined;
onBeforeUnmount(() => {
  preview = undefined;
});

async function loadCurrent() {
  const entry = current.value;
  if (!entry || entry.loaded) {
    preview = undefined;
    loading.value = false;
    return;
  }
  loading.value = true;
  // An unavailable file stays selected so the user can retry.
  const request = loadContent(entry.id).catch(() => undefined);
  preview = request;
  await request;
  if (preview === request) loading.value = false;
}

watch(() => current.value?.id, loadCurrent, { immediate: true });

async function openConsole(id: string) {
  selectedId.value = id;
  await nextTick();
  const request = preview;
  if (request) await request;
  if (request === preview && current.value?.id === id) void openQuery();
}

watch(
  [() => current.value?.id, connectionId, keyword, () => current.value?.pinned],
  async () => {
    await nextTick();
    fileList.value?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: "nearest" });
  },
  { immediate: true },
);

function togglePin(id: string) {
  if (pinned.value.has(id)) pinned.value.delete(id);
  else pinned.value.add(id);
  selectedId.value = id;
}

async function openQuery(reveal?: { line: number; column: number }) {
  const entry = current.value;
  if (!entry?.loaded) return;
  const targetId = openTarget.value?.connectionId;
  emit("close");
  await nextTick();
  // A live tab may have a different target and unsaved edits. Navigate in
  // that document without reapplying the saved execution target.
  if (entry.tab) {
    if (reveal) queries.requestEditorReveal(entry.tab.id, reveal);
    queries.switchTab(entry.tab.id);
  } else if (entry.file) {
    queries.openSavedSql(entry.file, { reveal });
  }
  if (targetId) connections.activeConnectionId = targetId;
  if (entry.file) void library.recordFileUsage(entry.file.id);
}
</script>

<template>
  <Dialog :open="true" @update:open="!$event && !saving && emit('close')">
    <DialogContent class="flex h-[min(78vh,720px)] max-w-[1040px] flex-col gap-0 p-0" @open-auto-focus.prevent="searchInput?.focus()" @close-auto-focus.prevent>
      <DialogTitle class="flex shrink-0 items-center gap-2 px-5 pt-4 pb-3 text-base"> <SquareTerminal class="size-4" />{{ t("sqlLibrary.queryConsole") }} </DialogTitle>
      <form v-if="creating" class="border-b px-4 pb-3" @submit.prevent="createConsole">
        <div class="flex items-center gap-2">
          <input ref="nameInput" v-model="newName" class="h-8 min-w-0 flex-1 rounded-md border bg-background px-3 text-[13px] outline-none focus:ring-1 focus:ring-ring" :placeholder="t('sqlLibrary.consoleName')" :aria-label="t('sqlLibrary.consoleName')" :disabled="saving" />
          <select v-model="newConnection" class="h-8 w-[26%] truncate rounded-md border bg-background px-2 text-[13px]" :aria-label="t('sqlLibrary.targetConnection')" :disabled="saving">
            <option v-for="conn in availableConnections" :key="conn.id" :value="conn.id">{{ conn.name }}</option>
          </select>
          <Button variant="ghost" size="sm" type="button" :disabled="saving" @click="creating = false">{{ t("common.cancel") }}</Button>
          <Button size="sm" type="submit" :disabled="saving || !newConnection || !stripSqlExtension(newName.trim()).trim()">{{ t("sqlLibrary.newConsole") }}</Button>
        </div>
        <p v-if="createError" role="alert" class="mt-2 text-xs text-destructive">{{ createError }}</p>
      </form>
      <div v-else class="flex items-center gap-2 border-b px-4 pb-3">
        <div class="relative min-w-0 flex-1">
          <Search class="absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <input
            ref="searchInput"
            v-model="search"
            class="h-8 w-full rounded-md border bg-background px-8 text-[13px] outline-none focus:ring-1 focus:ring-ring"
            :placeholder="t('sqlLibrary.querySearch')"
            :aria-label="t('sqlLibrary.querySearch')"
            spellcheck="false"
            autocapitalize="off"
            autocorrect="off"
          />
          <button v-if="search" class="absolute top-1/2 right-2 -translate-y-1/2 text-muted-foreground hover:text-foreground" :aria-label="t('common.clear')" @click="search = ''"><X class="size-4" /></button>
        </div>
        <select v-model="connectionId" class="h-8 w-[26%] truncate rounded-md border bg-background px-2 text-[13px]" :aria-label="t('sqlLibrary.targetConnection')">
          <option :value="null">{{ t("sqlLibrary.allConnections") }}</option>
          <option v-for="[id, name] in connectionLabels" :key="id" :value="id">{{ name }}</option>
        </select>
        <Button size="sm" :disabled="!availableConnections.length" :title="availableConnections.length ? undefined : t('sqlLibrary.noTargetConnection')" @click="startCreate"><Plus class="size-3.5" />{{ t("sqlLibrary.newConsole") }}</Button>
      </div>
      <div v-if="incomplete" class="flex items-center justify-center gap-2 border-b py-1 text-xs">
        {{ t("sqlLibrary.queryLoadFailed") }} <button class="underline" @click="loadSearchContent">{{ t("common.retry") }}</button>
      </div>
      <div v-if="!current || !openTarget" class="flex flex-1 items-center justify-center text-muted-foreground">
        {{ searching || library.loadState === "loading" ? t("common.loading") : entries.length ? t("quickOpen.noResults") : availableConnections.length ? t("sqlLibrary.noConsoles") : t("sqlLibrary.noTargetConnection") }}
      </div>
      <div v-else :inert="saving" class="grid min-h-0 flex-1 grid-cols-[32%_minmax(0,1fr)]">
        <div ref="fileList" class="overflow-y-auto border-r bg-muted/20 p-2">
          <div v-for="entry in visible" :key="entry.id" class="group flex items-center rounded-md pr-1 hover:bg-accent/60" :class="{ 'bg-accent text-accent-foreground': current.id === entry.id }">
            <button class="min-w-0 flex-1 rounded-md px-2 py-2 text-left" :aria-current="current.id === entry.id" :title="[entry.name, entry.target].filter(Boolean).join(' / ')" @click="selectedId = entry.id">
              <span class="flex items-center gap-1.5 text-[13px] font-medium">
                <SquareTerminal class="size-3.5 shrink-0 text-muted-foreground" />
                <span class="truncate">{{ entry.name }}</span>
                <span v-if="entry.tab && queries.isTabDirty(entry.tab)" class="size-1.5 shrink-0 rounded-full bg-amber-500" />
              </span>
              <span class="mt-0.5 block truncate pl-5 text-xs text-muted-foreground">{{ entry.target }}</span>
            </button>
            <button
              class="rounded p-1 text-muted-foreground hover:bg-background focus-visible:opacity-100"
              :class="entry.pinned ? 'text-primary' : 'opacity-0 group-hover:opacity-100'"
              :aria-pressed="entry.pinned"
              :aria-label="t(entry.pinned ? 'contextMenu.unpin' : 'contextMenu.pin')"
              :title="t(entry.pinned ? 'contextMenu.unpin' : 'contextMenu.pin')"
              @click="togglePin(entry.id)"
            >
              <Pin class="size-3.5" :class="{ 'fill-current': entry.pinned }" />
            </button>
            <button
              class="rounded p-1 text-muted-foreground opacity-65 hover:bg-background hover:text-foreground focus-visible:opacity-100 group-hover:opacity-100"
              :aria-label="t('sqlLibrary.openConsole') + ' ' + entry.name + ' ' + entry.target"
              :title="t('sqlLibrary.openConsole')"
              @click="openConsole(entry.id)"
            >
              <ArrowUpRight class="size-3.5" />
            </button>
          </div>
        </div>
        <div class="flex min-h-0 flex-col">
          <div class="flex shrink-0 items-center gap-3 border-b px-4 py-3">
            <div class="min-w-0 flex-1">
              <div class="truncate font-medium" :title="current.name">{{ current.name }}</div>
              <div class="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
                <Database class="size-3 shrink-0" /><span class="truncate" :title="targetLabel(openTarget)">{{ targetLabel(openTarget) }}</span>
              </div>
            </div>
            <Button size="sm" variant="outline" :disabled="!current.loaded" @click="openQuery()">{{ t("sqlLibrary.openConsole") }}<ArrowUpRight class="size-3.5" /></Button>
          </div>
          <SqlQueryStatements v-if="current.loaded" :key="current.id" :sql="current.sql" :connection-id="openTarget.connectionId" :database="openTarget.database" :keyword="keyword" @jump="openQuery" />
          <div v-else class="m-auto text-xs text-muted-foreground">
            <template v-if="loading">{{ t("common.loading") }}</template>
            <div v-else class="flex items-center gap-2">
              <span>{{ t("sqlLibrary.queryLoadFailed") }}</span>
              <button class="underline" @click="loadCurrent">{{ t("common.retry") }}</button>
            </div>
          </div>
        </div>
      </div>
    </DialogContent>
  </Dialog>
</template>

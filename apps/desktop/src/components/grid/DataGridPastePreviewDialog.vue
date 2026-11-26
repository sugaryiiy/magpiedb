<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { ChevronLeft, ChevronRight } from "@lucide/vue";
import { useI18n } from "vue-i18n";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { DataGridPasteFormat, DataGridPasteMode } from "@/lib/dataGrid/dataGridClipboard";
import type { DataGridKeyPastePreview } from "@/lib/dataGrid/dataGridKeyPaste";

const PREVIEW_ROW_LIMIT = 5;
const PREVIEW_CELL_LIMIT = 160;

const props = defineProps<{
  impact: { overwrittenRows: number; newRows: number; skippedCells: number } | null;
  columns: readonly { source: string; target: string | null; targetIndex: number | null }[];
  targetColumns: readonly { index: number; name: string }[];
  rows: readonly (readonly (string | null)[])[];
  error?: string;
  canApply: boolean;
  canAppend: boolean;
  hasManualMapping: boolean;
  matchKeyColumns?: readonly string[];
  keyMatch?: DataGridKeyPastePreview;
}>();
const emit = defineEmits<{ apply: []; mapColumn: [sourceIndex: number, columnIndex: number | null]; resetMapping: [] }>();
const open = defineModel<boolean>("open", { default: false });
const format = defineModel<DataGridPasteFormat>("format", { default: "auto" });
const firstRowIsHeader = defineModel<boolean>("firstRowIsHeader", { default: false });
const mode = defineModel<DataGridPasteMode>("mode", { default: "overwrite" });
const { t } = useI18n();

const matchingByKey = computed(() => mode.value === "match-key");
const keyColumnIndexes = computed(() => new Set(props.targetColumns.filter(({ name }) => props.matchKeyColumns?.includes(name)).map(({ index }) => index)));
const keyMatchSummary = computed(() => {
  const match = props.keyMatch;
  if (!match) return [];
  return [
    { status: "matched", count: match.matchedRows },
    { status: "missing", count: match.missingRows },
    { status: "duplicate", count: match.duplicateRows },
    { status: "invalid", count: match.invalidRows },
    { status: "ambiguous", count: match.ambiguousRows },
    { status: "blocked", count: match.blockedRows },
    { status: "unchanged", count: match.unchangedRows },
  ];
});
const keyMatchesByRow = computed(() => new Map(props.keyMatch?.previewRows.map((row) => [row.row, row])));
const previewPage = ref(0);
const previewCount = computed(() => (matchingByKey.value ? (props.keyMatch?.previewRows.length ?? Math.min(PREVIEW_ROW_LIMIT, props.rows.length)) : props.rows.length));
const lastPreviewPage = computed(() => Math.max(0, Math.ceil(previewCount.value / PREVIEW_ROW_LIMIT) - 1));
const previewStart = computed(() => (matchingByKey.value ? Math.min(previewPage.value, lastPreviewPage.value) * PREVIEW_ROW_LIMIT : 0));
const previewRows = computed(() =>
  props.rows.slice(previewStart.value, previewStart.value + PREVIEW_ROW_LIMIT).map((cells, index) => {
    const number = previewStart.value + index + 1;
    return { cells, number, match: matchingByKey.value ? keyMatchesByRow.value.get(number) : undefined };
  }),
);

watch([open, mode, format, firstRowIsHeader], () => (previewPage.value = 0));

function changePreviewPage(offset: number) {
  previewPage.value = Math.max(0, Math.min(lastPreviewPage.value, Math.floor(previewStart.value / PREVIEW_ROW_LIMIT) + offset));
}

function previewText(value: string) {
  return value.length > PREVIEW_CELL_LIMIT ? `${value.slice(0, PREVIEW_CELL_LIMIT)}…` : value;
}

function mapColumn(sourceIndex: number, event: Event) {
  const { value } = event.currentTarget as HTMLSelectElement;
  emit("mapColumn", sourceIndex, value === "" ? null : Number(value));
}
</script>

<template>
  <Dialog v-model:open="open">
    <DialogContent class="flex min-w-0 flex-col sm:max-w-[760px]" data-grid-paste-preview>
      <DialogHeader class="shrink-0 pr-8">
        <DialogTitle>{{ t("grid.pastePreview.title") }}</DialogTitle>
        <DialogDescription>{{ t("grid.pastePreview.description") }}</DialogDescription>
      </DialogHeader>

      <div class="flex shrink-0 flex-wrap items-end gap-x-5 gap-y-3">
        <div class="min-w-40 space-y-1.5">
          <label for="grid-paste-format" class="text-xs font-medium">{{ t("grid.pastePreview.format") }}</label>
          <Select v-model="format">
            <SelectTrigger id="grid-paste-format">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="auto">{{ t("grid.pastePreview.formatAuto") }}</SelectItem>
              <SelectItem value="csv">CSV</SelectItem>
              <SelectItem value="tsv">TSV</SelectItem>
              <SelectItem value="text">{{ t("grid.pastePreview.formatText") }}</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div class="min-w-48 space-y-1.5">
          <label for="grid-paste-mode" class="text-xs font-medium">{{ t("grid.pastePreview.mode") }}</label>
          <select id="grid-paste-mode" v-model="mode" data-grid-paste-mode class="block h-8 w-full rounded-md border border-input bg-background px-2 text-sm text-foreground [color-scheme:light] dark:[color-scheme:dark]">
            <option value="overwrite">{{ t("grid.pastePreview.modeOverwrite") }}</option>
            <option value="append" :disabled="!canAppend">{{ t("grid.pastePreview.modeAppend") }}</option>
            <option v-if="matchKeyColumns?.length" value="match-key">{{ t("grid.pastePreview.modeMatchKey") }}</option>
          </select>
        </div>
        <label class="flex min-h-8 items-center gap-2 text-sm" :class="{ 'text-muted-foreground': format === 'text' }">
          <input v-model="firstRowIsHeader" type="checkbox" :disabled="format === 'text'" class="h-3.5 w-3.5 accent-primary" />
          {{ t("grid.pastePreview.firstRowIsHeader") }}
        </label>
      </div>

      <div v-if="matchingByKey" class="shrink-0 space-y-2">
        <p class="break-words text-xs text-muted-foreground" data-grid-paste-match-scope>{{ t("grid.pastePreview.matchKeyScope", { columns: matchKeyColumns?.join(", ") ?? "" }) }}</p>
        <dl v-if="keyMatch" aria-live="polite" data-grid-paste-match-summary class="grid grid-cols-2 gap-x-3 gap-y-1.5 border-y border-border py-2 text-xs sm:grid-cols-4">
          <div v-for="entry in keyMatchSummary" :key="entry.status" class="flex flex-wrap items-baseline gap-x-1.5" :data-grid-paste-match-count="entry.status">
            <dt class="text-muted-foreground">{{ t(`grid.pastePreview.matchKeyStatus.${entry.status}`) }}</dt>
            <dd class="font-medium tabular-nums">{{ entry.count }}</dd>
          </div>
          <div v-if="impact" class="flex flex-wrap items-baseline gap-x-1.5" data-grid-paste-match-count="skippedCells">
            <dt class="text-muted-foreground">{{ t("grid.pastePreview.skippedCells") }}</dt>
            <dd class="font-medium tabular-nums">{{ impact.skippedCells }}</dd>
          </div>
        </dl>
      </div>

      <dl v-else-if="impact" aria-live="polite" class="grid shrink-0 grid-cols-3 border-y border-border py-2 text-xs">
        <div class="flex flex-wrap items-baseline gap-x-2 px-2">
          <dt class="text-muted-foreground">{{ t("grid.pastePreview.overwrittenRows") }}</dt>
          <dd class="font-medium tabular-nums">{{ impact.overwrittenRows }}</dd>
        </div>
        <div class="flex flex-wrap items-baseline gap-x-2 border-x border-border px-2">
          <dt class="text-muted-foreground">{{ t("grid.pastePreview.newRows") }}</dt>
          <dd class="font-medium tabular-nums">{{ impact.newRows }}</dd>
        </div>
        <div class="flex flex-wrap items-baseline gap-x-2 px-2">
          <dt class="text-muted-foreground">{{ t("grid.pastePreview.skippedCells") }}</dt>
          <dd class="font-medium tabular-nums">{{ impact.skippedCells }}</dd>
        </div>
      </dl>

      <div v-if="columns.length" class="min-h-0 space-y-1.5 overflow-y-auto">
        <Button v-if="hasManualMapping" type="button" variant="outline" size="sm" data-grid-paste-reset-mapping @click="emit('resetMapping')">{{ t("grid.pastePreview.resetMapping") }}</Button>
        <div class="max-h-64 overflow-auto rounded-md border border-border" role="region" :aria-label="t('grid.pastePreview.title')" tabindex="0">
          <table class="min-w-full text-left text-xs">
            <thead class="bg-muted/40">
              <tr class="border-b border-border">
                <th scope="row" class="whitespace-nowrap px-3 py-1.5 font-medium">{{ t("grid.pastePreview.sourceColumn") }}</th>
                <th v-if="matchingByKey" scope="col" rowspan="2" class="min-w-36 px-3 py-1.5 font-medium">{{ t("grid.pastePreview.matchKeyResult") }}</th>
                <th v-for="(column, index) in columns" :key="index" scope="col" class="min-w-28 max-w-52 break-all px-3 py-1.5 font-mono font-medium">{{ previewText(column.source) }}</th>
              </tr>
              <tr class="border-b border-border">
                <th scope="row" class="whitespace-nowrap px-3 py-1.5 font-medium">{{ t("grid.pastePreview.targetColumn") }}</th>
                <th v-for="(column, index) in columns" :key="index" scope="col" class="max-w-52 px-3 py-1.5 font-medium" :data-grid-paste-target="column.target ?? ''">
                  <select
                    :value="column.targetIndex ?? ''"
                    :data-grid-paste-map-column="index"
                    :aria-label="t('grid.pastePreview.mapColumn', { column: previewText(column.source) })"
                    class="block h-7 w-full rounded-md border border-input bg-background px-1.5 text-xs text-foreground [color-scheme:light] dark:[color-scheme:dark]"
                    @change="mapColumn(index, $event)"
                  >
                    <option value="">{{ t("grid.pastePreview.skipColumn") }}</option>
                    <option v-for="target in targetColumns" :key="target.index" :value="target.index">{{ previewText(target.name) }}</option>
                  </select>
                  <span v-if="matchingByKey && column.targetIndex !== null && keyColumnIndexes.has(column.targetIndex)" class="mt-0.5 block text-muted-foreground" data-grid-paste-key-column>
                    {{ t("grid.pastePreview.matchKeyIdentifier") }}
                  </span>
                  <span v-else-if="column.targetIndex !== null && column.target === null" class="mt-0.5 block text-muted-foreground">{{ t("grid.pastePreview.skippedColumn") }}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in previewRows" :key="row.number" class="border-b border-border last:border-b-0">
                <th scope="row" class="px-3 py-1.5 font-normal tabular-nums text-muted-foreground">{{ row.number }}</th>
                <td v-if="matchingByKey" class="px-3 py-1.5 align-top" :data-grid-paste-row-status="row.match?.status">
                  <span v-if="row.match" :class="row.match.status === 'matched' ? 'font-medium text-foreground' : 'text-muted-foreground'">{{ t(`grid.pastePreview.matchKeyStatus.${row.match.status}`) }}</span>
                  <span v-else class="text-muted-foreground">—</span>
                  <span v-if="row.match?.target" class="block text-muted-foreground" data-grid-paste-row-target>{{ t("grid.pastePreview.matchKeyLoadedRow", { row: row.match.target }) }}</span>
                </td>
                <td v-for="(_, columnIndex) in columns" :key="columnIndex" class="max-w-52 whitespace-pre-wrap break-all px-3 py-1.5 align-top font-mono">
                  <span v-if="row.cells[columnIndex] === null" class="italic text-muted-foreground">NULL</span>
                  <span v-else>{{ previewText(row.cells[columnIndex] ?? "—") }}</span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <div v-if="matchingByKey && lastPreviewPage > 0" class="flex items-center justify-between gap-3">
          <p aria-live="polite" class="text-xs text-muted-foreground">{{ t("grid.pastePreview.matchKeyPreviewRange", { start: previewStart + 1, end: previewStart + previewRows.length, total: rows.length }) }}</p>
          <div class="flex shrink-0 gap-1">
            <Button type="button" variant="outline" size="icon-sm" :aria-label="t('grid.pastePreview.matchKeyPreviousRows')" :disabled="previewStart === 0" data-grid-paste-match-previous @click="changePreviewPage(-1)">
              <ChevronLeft aria-hidden="true" />
            </Button>
            <Button type="button" variant="outline" size="icon-sm" :aria-label="t('grid.pastePreview.matchKeyNextRows')" :disabled="previewStart + previewRows.length >= previewCount" data-grid-paste-match-next @click="changePreviewPage(1)">
              <ChevronRight aria-hidden="true" />
            </Button>
          </div>
        </div>
        <p v-else-if="rows.length > PREVIEW_ROW_LIMIT" class="text-xs text-muted-foreground">{{ t("grid.pastePreview.previewLimit", { visible: PREVIEW_ROW_LIMIT, total: rows.length }) }}</p>
      </div>

      <p v-if="error" role="alert" class="shrink-0 text-xs text-destructive">{{ error }}</p>

      <DialogFooter class="shrink-0">
        <Button type="button" variant="outline" @click="open = false">{{ t("common.cancel") }}</Button>
        <Button type="button" :disabled="!canApply" data-grid-paste-preview-apply @click="emit('apply')">{{ t("grid.pastePreview.apply") }}</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>

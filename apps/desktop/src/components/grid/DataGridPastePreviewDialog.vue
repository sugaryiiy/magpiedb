<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { DataGridPasteFormat } from "@/lib/dataGrid/gridSelection";

const PREVIEW_ROW_LIMIT = 5;
const PREVIEW_CELL_LIMIT = 160;

const props = defineProps<{
  impact: { overwrittenRows: number; newRows: number; skippedCells: number } | null;
  columns: readonly { source: string; target: string | null }[];
  rows: readonly (readonly (string | null)[])[];
  error?: string;
  canApply: boolean;
}>();
const emit = defineEmits<{ apply: [] }>();
const open = defineModel<boolean>("open", { default: false });
const format = defineModel<DataGridPasteFormat>("format", { default: "auto" });
const firstRowIsHeader = defineModel<boolean>("firstRowIsHeader", { default: false });
const { t } = useI18n();

const previewRows = computed(() => props.rows.slice(0, PREVIEW_ROW_LIMIT));

function previewText(value: string) {
  return value.length > PREVIEW_CELL_LIMIT ? `${value.slice(0, PREVIEW_CELL_LIMIT)}…` : value;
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
        <label class="flex min-h-8 items-center gap-2 text-sm" :class="{ 'text-muted-foreground': format === 'text' }">
          <input v-model="firstRowIsHeader" type="checkbox" :disabled="format === 'text'" class="h-3.5 w-3.5 accent-primary" />
          {{ t("grid.pastePreview.firstRowIsHeader") }}
        </label>
      </div>

      <dl v-if="impact" aria-live="polite" class="grid shrink-0 grid-cols-3 border-y border-border py-2 text-xs">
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
        <div class="max-h-64 overflow-auto rounded-md border border-border" role="region" :aria-label="t('grid.pastePreview.title')" tabindex="0">
          <table class="min-w-full text-left text-xs">
            <thead class="bg-muted/40">
              <tr class="border-b border-border">
                <th scope="row" class="whitespace-nowrap px-3 py-1.5 font-medium">{{ t("grid.pastePreview.sourceColumn") }}</th>
                <th v-for="(column, index) in columns" :key="index" scope="col" class="min-w-28 max-w-52 break-all px-3 py-1.5 font-mono font-medium">{{ previewText(column.source) }}</th>
              </tr>
              <tr class="border-b border-border">
                <th scope="row" class="whitespace-nowrap px-3 py-1.5 font-medium">{{ t("grid.pastePreview.targetColumn") }}</th>
                <th v-for="(column, index) in columns" :key="index" scope="col" class="max-w-52 break-all px-3 py-1.5 font-mono font-medium" :class="{ 'text-muted-foreground': column.target === null }">
                  {{ column.target === null ? t("grid.pastePreview.skippedColumn") : previewText(column.target) }}
                </th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="(row, rowIndex) in previewRows" :key="rowIndex" class="border-b border-border last:border-b-0">
                <th scope="row" class="px-3 py-1.5 font-normal tabular-nums text-muted-foreground">{{ rowIndex + 1 }}</th>
                <td v-for="(_, columnIndex) in columns" :key="columnIndex" class="max-w-52 whitespace-pre-wrap break-all px-3 py-1.5 align-top font-mono">
                  <span v-if="row[columnIndex] === null" class="italic text-muted-foreground">NULL</span>
                  <span v-else>{{ previewText(row[columnIndex] ?? "—") }}</span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <p v-if="rows.length > PREVIEW_ROW_LIMIT" class="text-xs text-muted-foreground">{{ t("grid.pastePreview.previewLimit", { visible: PREVIEW_ROW_LIMIT, total: rows.length }) }}</p>
      </div>

      <p v-if="error" role="alert" class="shrink-0 text-xs text-destructive">{{ error }}</p>

      <DialogFooter class="shrink-0">
        <Button type="button" variant="outline" @click="open = false">{{ t("common.cancel") }}</Button>
        <Button type="button" :disabled="!canApply" data-grid-paste-preview-apply @click="emit('apply')">{{ t("grid.pastePreview.apply") }}</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>

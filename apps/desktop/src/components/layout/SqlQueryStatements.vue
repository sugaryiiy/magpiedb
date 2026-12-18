<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef, watch, watchEffect } from "vue";
import { CornerDownRight } from "@lucide/vue";
import { useI18n } from "vue-i18n";
import { useConnectionStore } from "@/stores/connectionStore";
import { useSettingsStore } from "@/stores/settingsStore";
import { savedSqlStatements } from "@/lib/savedSql/savedSqlStatements";
import { formatSnippetLine, splitSearchMatchSegments } from "@/lib/savedSql/savedSqlSearch";
import { createSqlStatementAnalysisWorker } from "@/lib/sql/sqlStatementAnalysisWorker";
import { executableStatementRanges } from "@/lib/sql/sqlStatementRanges";
import { enabledSqlParameterSyntaxes, resolveSqlVariableSyntaxToggles } from "@/lib/sql/sqlVariableSyntax";
import { shouldUseQueryEditorLargeDocumentMode } from "@/lib/editor/queryEditorLargeDocument";

const props = defineProps<{ sql: string; connectionId: string; database: string; keyword: string }>();
const emit = defineEmits<{ jump: [position: { line: number; column: number }] }>();
const { t } = useI18n();
const connections = useConnectionStore();
const settings = useSettingsStore();
const worker = createSqlStatementAnalysisWorker();
onBeforeUnmount(() => worker.dispose());
const statements = shallowRef<ReturnType<typeof savedSqlStatements> | null>(null);
const list = ref<HTMLElement>();
const pageSize = 80;
const limit = ref(pageSize);

watchEffect(async (onCleanup) => {
  const sql = props.sql.replace(/\r\n?/g, "\n");
  const databaseType = connections.getConfig(props.connectionId)?.db_type;
  const toggles = resolveSqlVariableSyntaxToggles(settings.editorSettings.sqlVariableSyntaxOverrides, databaseType, settings.editorSettings.sqlVariableSubstitutionEnabled);
  const parameterOptions = {
    databaseType,
    compatibilityMode: databaseType === "opengauss" ? connections.databaseCompatibilityMode(props.connectionId, props.database) : undefined,
    enabledSyntaxes: enabledSqlParameterSyntaxes(toggles),
  };
  statements.value = null;
  if (shouldUseQueryEditorLargeDocumentMode(sql)) {
    let cancelled = false;
    onCleanup(() => {
      cancelled = true;
      worker.cancel();
    });
    const result = await worker.analyze({ sql, databaseType, parameterOptions });
    if (!cancelled) statements.value = savedSqlStatements(sql, result?.ranges ?? []);
  } else {
    statements.value = savedSqlStatements(sql, executableStatementRanges(sql, databaseType, parameterOptions));
  }
});

const matches = computed(() => {
  const rows = statements.value ?? [];
  if (!props.keyword) return rows;
  const filtered = rows.filter((row) => row.sql.toLowerCase().includes(props.keyword) || row.comment.toLowerCase().includes(props.keyword));
  // The file itself can match by name, folder or connection.
  return filtered.length ? filtered : rows;
});

watch([statements, () => props.keyword], () => {
  limit.value = pageSize;
  if (list.value) list.value.scrollTop = 0;
});

function snippet(text: string) {
  return splitSearchMatchSegments(formatSnippetLine(text, props.keyword, 180).replace(/\s+/g, " "), props.keyword);
}
</script>

<template>
  <div v-if="!matches.length" class="m-auto text-[13px] text-muted-foreground">{{ statements ? t("sqlLibrary.noStatements") : t("common.loading") }}</div>
  <template v-else>
    <div class="flex shrink-0 items-center justify-between gap-2 bg-muted/30 px-4 py-2 text-xs text-muted-foreground">
      <span>{{ t("sqlLibrary.statementCount", { count: matches.length }) }}</span>
      <span class="truncate">{{ t("sqlLibrary.jumpHint") }}</span>
    </div>
    <div ref="list" class="min-h-0 flex-1 overflow-y-auto">
      <button v-for="row in matches.slice(0, limit)" :key="row.line + '-' + row.column" class="group flex w-full items-start gap-3 border-b border-border/60 px-4 py-3 text-left hover:bg-accent/60 focus-visible:bg-accent" @click="emit('jump', { line: row.line, column: row.column })">
        <span class="min-w-8 shrink-0 pt-0.5 font-mono text-xs text-muted-foreground">L{{ row.line }}</span>
        <span class="min-w-0 flex-1">
          <span v-if="row.comment" class="mb-1 block truncate text-[13px] font-medium">{{ formatSnippetLine(row.comment, keyword) }}</span>
          <code class="line-clamp-2 font-mono text-[13px] leading-5 [overflow-wrap:anywhere]" :class="{ 'text-muted-foreground': row.comment }">
            <template v-for="(part, i) in snippet(row.sql)" :key="i">
              <mark v-if="part.matched" class="rounded-sm bg-amber-200 text-zinc-900">{{ part.text }}</mark>
              <span v-else>{{ part.text }}</span>
            </template>
          </code>
        </span>
        <CornerDownRight class="mt-0.5 size-4 shrink-0 text-muted-foreground group-hover:text-foreground" />
      </button>
      <button v-if="matches.length > limit" class="w-full py-3 text-xs text-primary hover:underline" @click="limit += pageSize">{{ t("common.more") }}</button>
    </div>
  </template>
</template>

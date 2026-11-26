<script setup lang="ts">
import { computed, ref, useId } from "vue";
import { Bookmark, Check, ChevronDown, Pencil, Plus, Save, Trash2 } from "@lucide/vue";
import { useI18n } from "vue-i18n";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { DATA_GRID_SAVED_VIEW_NAME_LIMIT, dataGridSavedViewNameKey } from "@/lib/dataGrid/dataGridSavedViewStorage";

type SavedView = { id: string; name: string };
type ViewAction = { kind: "create" } | { kind: "update" | "rename" | "remove"; view: SavedView };

const props = defineProps<{
  views: readonly SavedView[];
  activeId?: string | null;
  disabled?: boolean;
  compact?: boolean;
}>();
const emit = defineEmits<{
  apply: [id: string];
  create: [name: string];
  update: [id: string];
  rename: [id: string, name: string];
  remove: [id: string];
}>();

const { t } = useI18n();
const trigger = ref<HTMLButtonElement>();
const nameInput = ref<HTMLInputElement>();
const nameInputId = useId();
const action = ref<ViewAction | null>(null);
const name = ref("");
const activeView = computed(() => props.views.find((view) => view.id === props.activeId));
const naming = computed(() => action.value?.kind === "create" || action.value?.kind === "rename");
const normalizedName = computed(() => name.value.trim());
const duplicateName = computed(() => {
  if (!naming.value || !normalizedName.value) return false;
  const renameId = action.value?.kind === "rename" ? action.value.view.id : null;
  const nameKey = dataGridSavedViewNameKey(normalizedName.value);
  return props.views.some((view) => view.id !== renameId && dataGridSavedViewNameKey(view.name) === nameKey);
});
const confirmDisabled = computed(() => props.disabled || (naming.value && (!normalizedName.value || duplicateName.value)));
const actionTitle = computed(() => (action.value ? t(`grid.savedViews.${action.value.kind}`) : ""));
const actionDescription = computed(() => {
  const current = action.value;
  if (current?.kind === "create") return t("grid.savedViews.createDescription");
  if (current?.kind === "update" || current?.kind === "remove") return t(`grid.savedViews.${current.kind}Description`, { name: current.view.name });
  return "";
});

function openAction(nextAction: ViewAction) {
  name.value = nextAction.kind === "rename" ? nextAction.view.name : "";
  action.value = nextAction;
}

function confirmAction() {
  const current = action.value;
  if (!current || confirmDisabled.value) return;
  switch (current.kind) {
    case "create":
      emit("create", normalizedName.value);
      break;
    case "update":
      emit("update", current.view.id);
      break;
    case "rename":
      emit("rename", current.view.id, normalizedName.value);
      break;
    case "remove":
      emit("remove", current.view.id);
      break;
  }
  action.value = null;
}

function focusNameOnOpen(event: Event) {
  if (!nameInput.value) return;
  event.preventDefault();
  nameInput.value.focus();
  nameInput.value.select();
}
</script>

<template>
  <DropdownMenu>
    <DropdownMenuTrigger as-child :disabled="disabled">
      <button
        ref="trigger"
        type="button"
        data-grid-saved-views
        class="inline-flex h-5 shrink-0 items-center gap-1 rounded-md px-1.5 text-xs font-medium outline-none hover:bg-accent focus-visible:ring-1 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50"
        :class="{ 'bg-primary/10 text-primary hover:bg-primary/15': activeView }"
        :aria-label="activeView ? t('grid.savedViews.activeLabel', { name: activeView.name }) : t('grid.savedViews.label')"
        :title="activeView ? t('grid.savedViews.activeLabel', { name: activeView.name }) : t('grid.savedViews.label')"
      >
        <Bookmark class="size-3 shrink-0" aria-hidden="true" />
        <span v-if="!compact" class="max-w-32 truncate">{{ activeView?.name ?? t("grid.savedViews.label") }}</span>
        <ChevronDown v-if="!compact" class="size-3 shrink-0 opacity-65" aria-hidden="true" />
      </button>
    </DropdownMenuTrigger>
    <DropdownMenuContent align="start" class="w-56" @close-auto-focus="(event) => action && event.preventDefault()">
      <DropdownMenuItem v-for="view in views" :key="view.id" :data-grid-saved-view-apply="view.id" :text-value="view.name" :disabled="disabled" @select="emit('apply', view.id)">
        <Check v-if="view.id === activeId" class="size-4 text-primary" aria-hidden="true" />
        <Bookmark v-else class="size-4 opacity-55" aria-hidden="true" />
        <span class="truncate" :title="view.name">{{ view.name }}</span>
        <span v-if="view.id === activeId" class="sr-only">{{ t("grid.savedViews.current") }}</span>
      </DropdownMenuItem>
      <DropdownMenuSeparator v-if="views.length" />
      <DropdownMenuItem data-grid-saved-view-create :disabled="disabled" @select="openAction({ kind: 'create' })">
        <Plus aria-hidden="true" />
        {{ t("grid.savedViews.create") }}
      </DropdownMenuItem>
      <template v-if="activeView">
        <DropdownMenuItem data-grid-saved-view-update :disabled="disabled" @select="openAction({ kind: 'update', view: activeView })">
          <Save aria-hidden="true" />
          {{ t("grid.savedViews.update") }}
        </DropdownMenuItem>
        <DropdownMenuItem data-grid-saved-view-rename :disabled="disabled" @select="openAction({ kind: 'rename', view: activeView })">
          <Pencil aria-hidden="true" />
          {{ t("grid.savedViews.rename") }}
        </DropdownMenuItem>
        <DropdownMenuItem data-grid-saved-view-remove variant="destructive" :disabled="disabled" @select="openAction({ kind: 'remove', view: activeView })">
          <Trash2 aria-hidden="true" />
          {{ t("grid.savedViews.remove") }}
        </DropdownMenuItem>
      </template>
    </DropdownMenuContent>
  </DropdownMenu>

  <Dialog :open="!!action" @update:open="(open) => !open && (action = null)">
    <DialogContent @open-auto-focus="focusNameOnOpen" @close-auto-focus.prevent="trigger?.focus()">
      <form class="grid min-w-0 gap-4" @submit.prevent="confirmAction">
        <DialogHeader class="pr-8">
          <DialogTitle>{{ actionTitle }}</DialogTitle>
          <DialogDescription v-if="actionDescription">{{ actionDescription }}</DialogDescription>
        </DialogHeader>
        <div v-if="naming" class="space-y-1.5">
          <label :for="nameInputId" class="text-xs font-medium">{{ t("grid.savedViews.name") }}</label>
          <input
            :id="nameInputId"
            ref="nameInput"
            v-model="name"
            type="text"
            class="block h-9 w-full rounded-md border border-input bg-background px-3 text-sm outline-none focus-visible:ring-1 focus-visible:ring-ring"
            :maxlength="DATA_GRID_SAVED_VIEW_NAME_LIMIT"
            :aria-invalid="duplicateName || undefined"
            :aria-describedby="duplicateName ? `${nameInputId}-error` : undefined"
            data-grid-saved-view-name
          />
          <p v-if="duplicateName" :id="`${nameInputId}-error`" class="text-xs text-destructive">{{ t("grid.savedViews.duplicateName") }}</p>
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" @click="action = null">{{ t("common.cancel") }}</Button>
          <Button type="submit" :disabled="confirmDisabled" :variant="action?.kind === 'remove' ? 'destructive' : 'default'" data-grid-saved-view-confirm>
            {{ action?.kind === "remove" ? t("common.delete") : t("common.save") }}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
</template>

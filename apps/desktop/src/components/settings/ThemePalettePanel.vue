<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import { Check, RotateCcw, TriangleAlert } from "@lucide/vue";
import { useTheme } from "@/composables/useTheme";
import { APP_CUSTOM_UI_COLOR_DEFS, APP_THEME_PALETTES, CUSTOM_UI_NAME_MAX_LENGTH, deriveCustomUiColors, wcagContrastRatio, type AppCustomUiColors, type AppThemePalette } from "@/lib/app/appTheme";
import { createDelayedPreview } from "@/lib/common/delayedPreview";

const props = defineProps<{ active: boolean }>();
const { t } = useI18n();
const { isDark, customUiName, setCustomUiName, savedThemePalette, activeCustomUiColors, previewThemePalette, clearThemePalettePreview, setThemePalette, setCustomUiColors, resetCustomUiColors } = useTheme();
const preview = createDelayedPreview(previewThemePalette, 200);
const customFields = ref<HTMLElement>();

// Scrolling or opening settings under a stationary pointer must not change the theme.
function previewOnMove(event: PointerEvent, palette: AppThemePalette) {
  if (props.active && event.pointerType === "mouse") preview.schedule(palette);
}

function stopPreview() {
  preview.cancel();
  clearThemePalettePreview();
}

async function selectPalette(value: AppThemePalette) {
  preview.cancel();
  setThemePalette(value);
  if (value === "custom") {
    await nextTick();
    customFields.value?.scrollIntoView({ block: "nearest" });
  }
}

// The settings page can remain mounted behind another workbench tab.
watch(
  () => props.active,
  (active) => {
    if (!active) stopPreview();
  },
);
onBeforeUnmount(stopPreview);

const customPreviewStyle = computed(() => {
  const colors = activeCustomUiColors.value;
  return { ...deriveCustomUiColors(colors), ...Object.fromEntries(APP_CUSTOM_UI_COLOR_DEFS.map(({ varName, key }) => [varName, colors[key]])) };
});
const contrast = computed(() => {
  const { background, foreground, sidebar } = activeCustomUiColors.value;
  return Math.min(wcagContrastRatio(foreground, background), wcagContrastRatio(foreground, sidebar));
});

function updateName(event: Event) {
  const input = event.target as HTMLInputElement;
  setCustomUiName(input.value);
  input.value = customUiName.value;
}

function updateColor(key: keyof AppCustomUiColors, event: Event) {
  const input = event.target as HTMLInputElement;
  const hex = input.value.trim().replace(/^#/, "");
  if (/^[\da-f]{6}$/i.test(hex)) setCustomUiColors({ ...activeCustomUiColors.value, [key]: "#" + hex.toLowerCase() });
  input.value = activeCustomUiColors.value[key];
}
</script>

<template>
  <div class="space-y-2.5">
    <div class="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
      <h3 class="text-sm font-medium">{{ t("settings.colorTheme") }}</h3>
      <span class="text-xs text-muted-foreground">{{ t("settings.themePaletteHint") }}</span>
    </div>
    <div class="palette-grid" role="group" :aria-label="t('settings.colorTheme')">
      <button
        v-for="option in APP_THEME_PALETTES"
        :key="option.value"
        type="button"
        class="palette-option"
        :data-palette="option.value"
        :aria-pressed="savedThemePalette === option.value"
        :title="option.value === 'custom' && customUiName ? customUiName : undefined"
        @pointermove="previewOnMove($event, option.value)"
        @pointerleave="stopPreview"
        @focus="($event.target as HTMLElement).matches(':focus-visible') && active && preview.schedule(option.value)"
        @blur="stopPreview"
        @keydown.esc="stopPreview"
        @click="selectPalette(option.value)"
      >
        <svg aria-hidden="true" viewBox="0 0 144 52" preserveAspectRatio="none" class="dbx-theme-preview" :class="[option.className, { dark: isDark }]" :data-theme-palette="option.value" :style="option.value === 'custom' ? customPreviewStyle : undefined">
          <rect width="144" height="52" fill="var(--workbench-surface)" />
          <rect width="144" height="12" fill="var(--workbench-chrome)" />
          <rect y="12" width="39" height="40" fill="var(--workbench-sidebar)" />
          <path d="M0 12H144 M39 12V52" stroke="var(--workbench-border)" />
          <g fill="var(--workbench-text)" opacity=".42">
            <circle cx="7" cy="6" r="1.6" />
            <circle cx="13" cy="6" r="1.6" />
            <circle cx="19" cy="6" r="1.6" />
          </g>
          <path d="M39 11H74 M49 21H68 M49 35H63 M71 42H92" fill="none" stroke="var(--workbench-accent)" stroke-width="2" opacity=".8" />
          <path d="M7 21H30 M12 28H33 M12 35H28 M12 42H31" stroke="var(--workbench-text)" stroke-width="2.2" opacity=".38" />
          <path d="M72 21H102 M57 28H75 M79 28H115 M67 35H97 M57 42H67" stroke="var(--workbench-text)" stroke-width="2.2" opacity=".65" />
          <rect x="123" y="4" width="15" height="4" rx="2" fill="var(--workbench-accent)" opacity=".65" />
        </svg>
        <span class="flex h-7 items-center justify-between gap-1 px-2 text-xs">
          <span class="truncate">{{ option.value === "custom" && customUiName ? customUiName : t(option.labelKey) }}</span>
          <Check v-if="savedThemePalette === option.value" class="size-3.5 shrink-0" :stroke-width="3" aria-hidden="true" />
        </span>
      </button>
    </div>

    <div v-if="savedThemePalette === 'custom'" :key="String(isDark)" ref="customFields" class="custom-colors" :class="{ 'low-contrast': contrast < 4.5 }">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <label class="flex min-w-0 flex-wrap items-center gap-2 text-xs font-medium">
          {{ t("settings.customUiName") }}
          <input type="text" class="custom-name" :maxlength="CUSTOM_UI_NAME_MAX_LENGTH" :placeholder="t('settings.themePaletteCustom')" :value="customUiName" @change="updateName" @keydown.enter="!$event.isComposing && ($event.target as HTMLInputElement).blur()" />
        </label>
        <span class="ml-auto text-xs font-medium">{{ t(isDark ? "settings.customUiEditingDark" : "settings.customUiEditingLight") }}</span>
        <button type="button" class="inline-flex items-center gap-1 text-xs hover:underline" @click="resetCustomUiColors"><RotateCcw class="size-3" />{{ t("settings.customUiReset") }}</button>
      </div>
      <div class="color-grid">
        <div v-for="def in APP_CUSTOM_UI_COLOR_DEFS" :key="def.key" class="min-w-0">
          <label :for="'hex-' + def.key" class="text-xs">{{ t(def.labelKey) }}</label>
          <div class="color-field">
            <input type="color" :aria-label="t(def.labelKey)" :value="activeCustomUiColors[def.key]" @input="updateColor(def.key, $event)" />
            <input :id="'hex-' + def.key" type="text" spellcheck="false" maxlength="7" pattern="#?[a-fA-F0-9]{6}" :value="activeCustomUiColors[def.key]" @change="updateColor(def.key, $event)" @keydown.enter.prevent="($event.target as HTMLInputElement).blur()" />
          </div>
        </div>
      </div>
      <p v-if="contrast < 4.5" role="status" class="flex items-center gap-1.5 text-xs"><TriangleAlert class="size-3.5 shrink-0" />{{ t("settings.customUiLowContrast", { ratio: contrast.toFixed(2) }) }}</p>
    </div>
  </div>
</template>

<style scoped>
.palette-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 0.625rem;
}
@container (max-width: 31rem) {
  .palette-grid {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}
@container (max-width: 23rem) {
  .palette-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
.palette-option {
  min-width: 0;
  overflow: hidden;
  border: 1px solid var(--border);
  border-radius: var(--dbx-radius-lg);
  background: var(--card);
  color: var(--card-foreground);
  cursor: pointer;
}
.palette-option:hover {
  border-color: rgba(var(--dbx-primary-rgb), 0.3);
}
.palette-option[aria-pressed="true"] {
  border-color: rgba(var(--dbx-primary-rgb), 0.5);
  font-weight: 600;
}
.palette-option[aria-pressed="true"] > span {
  background-color: rgba(var(--dbx-primary-rgb), 0.08);
}
.palette-option:focus-visible {
  outline: 2px solid var(--foreground);
  outline-offset: 3px;
}
.dbx-theme-preview {
  display: block;
  width: 100%;
  height: 3rem;
  height: clamp(2.5rem, 6.5cqi, 3.5rem);
  border-bottom: 1px solid var(--workbench-border);
}
.custom-colors {
  scroll-margin-bottom: 1rem;
  display: grid;
  gap: 0.625rem;
  padding: 0.75rem;
  border: 1px solid var(--border);
  border-radius: var(--dbx-radius-lg);
}
/* Keep the recovery controls readable even if two chosen colors coincide. */
.low-contrast {
  color: #191919;
  background: #fafafa;
  color-scheme: light;
}
.custom-name {
  width: 14rem;
  max-width: 100%;
  padding: 0.375rem 0.5rem;
  border: 1px solid currentColor;
  border-color: color-mix(in srgb, currentColor 25%, transparent);
  border-radius: var(--dbx-radius-md);
  background: transparent;
}
.custom-name:focus {
  outline: 1px solid currentColor;
}
.color-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(7rem, 1fr));
  gap: 0.625rem;
}
.color-field {
  display: flex;
  align-items: center;
  gap: 0.375rem;
  margin-top: 0.25rem;
  padding: 0.25rem;
  border: 1px solid currentColor;
  border-color: color-mix(in srgb, currentColor 25%, transparent);
  border-radius: var(--dbx-radius-md);
}
.color-field:focus-within {
  border-color: currentColor;
}
.color-field input[type="color"] {
  width: 1.5rem;
  height: 1.5rem;
  cursor: pointer;
}
.color-field input[type="text"] {
  width: 100%;
  min-width: 0;
  background: transparent;
  font: 0.75rem var(--font-mono);
  outline: none;
}
.color-field input:invalid {
  text-decoration: underline wavy;
}
</style>

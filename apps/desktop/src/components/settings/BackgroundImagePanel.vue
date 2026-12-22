<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import { Ban, Check, ImagePlus, RotateCcw } from "@lucide/vue";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/composables/useToast";
import { uuid } from "@/lib/common/utils";
import { readBackgroundImage } from "@/lib/backend/api";
import {
  BACKGROUND_IMAGE_DISPLAY_MODES,
  BACKGROUND_IMAGE_FILE_EXTENSIONS,
  BACKGROUND_IMAGE_MAX_BLUR_PX,
  BACKGROUND_IMAGE_STORAGE_LIMIT_BYTES,
  BACKGROUND_PRESETS,
  backgroundImageFileExtension,
  backgroundImageStyle,
  backgroundPreset,
  defaultBackgroundImageSettings,
  normalizeBackgroundImageDisplayMode,
  type BackgroundDraftFile,
  type BackgroundImageSettings,
} from "@/lib/app/appBackgroundImage";

const settings = defineModel<BackgroundImageSettings>({ required: true });
const draft = defineModel<BackgroundDraftFile | null>("file", { required: true });
const { t } = useI18n();
const { toast } = useToast();
const picker = ref<HTMLInputElement>();
const source = ref<string | null>(null);
const missing = ref(false);
const dragging = ref(false);
const preset = computed(() => backgroundPreset(settings.value.filePath));
const local = computed(() => !!settings.value.filePath && !preset.value);
const preview = computed(() => backgroundImageStyle(settings.value, source.value));
const transparency = computed(() => Math.round((1 - settings.value.opacity) * 100));
const accept = BACKGROUND_IMAGE_FILE_EXTENSIONS.map((ext) => "." + ext).join(",");
let selection = 0;

watch(
  () => settings.value.filePath,
  async (path, _, cleanup) => {
    missing.value = false;
    source.value = null;
    if (!path || backgroundPreset(path)) return;
    let disposed = false;
    let url: string | undefined;
    cleanup(() => {
      disposed = true;
      if (url) URL.revokeObjectURL(url);
    });
    try {
      const image = draft.value?.path === path ? draft.value.file : await readBackgroundImage(path);
      if (disposed) return;
      url = URL.createObjectURL(image);
      source.value = url;
    } catch {
      if (!disposed) missing.value = true;
    }
  },
  { immediate: true },
);

function select(path: string | null) {
  selection++;
  draft.value = null;
  settings.value = { ...settings.value, filePath: path, fileName: null };
}

function restoreDefaults() {
  settings.value = { ...defaultBackgroundImageSettings(), filePath: settings.value.filePath, fileName: settings.value.fileName };
}

async function choose(file?: File) {
  dragging.value = false;
  if (picker.value) picker.value.value = "";
  if (!file) return;
  const request = ++selection;
  if (file.size > BACKGROUND_IMAGE_STORAGE_LIMIT_BYTES) return toast(t("settings.backgroundImageTooLarge"), 4000);
  if (!backgroundImageFileExtension(file.name) || !file.size || (file.type && !/^image\/(png|jpeg|webp|bmp|gif|x-ms-bmp)$/i.test(file.type))) {
    return toast(t("settings.wallpaperInvalid"), 4000);
  }
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    if (request !== selection) return;
    const path = "wallpaper:" + uuid();
    draft.value = { path, file };
    settings.value = { ...settings.value, filePath: path, fileName: file.name };
  } catch {
    if (request === selection) toast(t("settings.wallpaperInvalid"), 4000);
  } finally {
    URL.revokeObjectURL(url);
  }
}

onBeforeUnmount(() => selection++);
</script>

<template>
  <div data-background-image-settings class="wallpapers space-y-3" :class="{ dragging }" @dragover.prevent="dragging = true" @dragleave.self="dragging = false" @drop.prevent.stop="choose($event.dataTransfer?.files[0])">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <span class="text-sm font-medium">{{ t("settings.backgroundImage") }}</span>
      <span class="text-xs text-muted-foreground">{{ t("settings.wallpaperHint") }}</span>
    </div>
    <div class="swatches">
      <button type="button" :aria-pressed="!settings.filePath" :title="t('settings.backgroundImageClear')" @click="select(null)">
        <span class="sample flex items-center justify-center bg-muted/40"><Ban class="size-4 text-muted-foreground" /></span>
        <span class="caption">{{ t("settings.backgroundImageNone") }}</span>
      </button>
      <button v-for="item in BACKGROUND_PRESETS" :key="item.id" type="button" :data-wallpaper="item.id" :aria-pressed="settings.filePath === item.id" @click="select(item.id)">
        <span class="sample" :style="{ backgroundImage: item.image }"></span>
        <span class="caption">{{ t(item.label) }}<Check v-if="settings.filePath === item.id" class="size-3.5 shrink-0" /></span>
      </button>
      <button type="button" class="choose" :aria-pressed="local" :title="settings.fileName || t('settings.backgroundImageChoose')" @click="picker?.click()">
        <span v-if="source" class="sample bg-cover bg-center" :style="{ backgroundImage: 'url(' + source + ')' }"></span>
        <span v-else class="sample flex items-center justify-center"><ImagePlus class="size-5 text-primary" /></span>
        <span class="caption"
          ><span class="truncate">{{ settings.fileName || t("settings.backgroundImageChoose") }}</span></span
        >
      </button>
      <input ref="picker" type="file" hidden :accept="accept" @change="choose(($event.target as HTMLInputElement).files?.[0])" />
    </div>
    <p v-if="missing" role="alert" class="text-xs text-destructive">{{ t("settings.backgroundImageMissing") }}</p>
    <div v-else-if="settings.filePath" class="controls">
      <div class="preview" aria-hidden="true">
        <div class="absolute inset-0" :style="preview"></div>
        <div class="absolute inset-0" :style="{ background: 'var(--background-solid, var(--background))', opacity: settings.opacity }"></div>
        <code class="relative text-xs leading-5"><b class="text-primary">SELECT</b> id, name<br /><b class="text-primary">FROM</b> users<br /><b class="text-primary">LIMIT</b> 100;</code>
      </div>
      <div class="min-w-0 space-y-3">
        <div class="flex flex-wrap items-center gap-2">
          <label v-if="local" for="background-image-display-mode" class="text-xs">{{ t("settings.backgroundImageDisplayMode") }}</label>
          <Select v-if="local" :model-value="settings.displayMode" @update:model-value="settings = { ...settings, displayMode: normalizeBackgroundImageDisplayMode($event) }">
            <SelectTrigger id="background-image-display-mode" class="h-7 w-28 text-xs"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem v-for="mode in BACKGROUND_IMAGE_DISPLAY_MODES" :key="mode" :value="mode">{{ t("settings.backgroundImageMode" + mode.charAt(0).toUpperCase() + mode.slice(1)) }}</SelectItem>
            </SelectContent>
          </Select>
          <button type="button" class="ml-auto flex items-center gap-1 text-xs hover:text-primary" @click="restoreDefaults"><RotateCcw class="size-3" />{{ t("settings.resetDefaults") }}</button>
          <button type="button" class="text-xs hover:text-destructive" @click="select(null)">{{ t("settings.backgroundImageClear") }}</button>
        </div>
        <div class="grid grid-cols-2 gap-5 text-xs">
          <label class="space-y-1">
            <span class="flex justify-between gap-1"
              >{{ t("settings.backgroundImageTransparency") }}<span>{{ transparency }}%</span></span
            >
            <input id="background-image-transparency" type="range" min="0" max="95" :value="transparency" class="w-full accent-primary" @input="settings = { ...settings, opacity: (100 - ($event.target as HTMLInputElement).valueAsNumber) / 100 }" />
          </label>
          <label class="space-y-1">
            <span class="flex justify-between gap-1"
              >{{ t("settings.backgroundImageBlur") }}<span>{{ settings.blur }}px</span></span
            >
            <input id="background-image-blur" type="range" min="0" :max="BACKGROUND_IMAGE_MAX_BLUR_PX" :value="settings.blur" class="w-full accent-primary" @input="settings = { ...settings, blur: ($event.target as HTMLInputElement).valueAsNumber }" />
          </label>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.wallpapers {
  container-type: inline-size;
}
.wallpapers.dragging {
  outline: 2px dashed var(--primary);
  outline-offset: 4px;
}
.dragging > * {
  pointer-events: none;
}
.swatches {
  display: grid;
  grid-template-columns: repeat(6, minmax(0, 1fr));
  gap: 10px;
}
.swatches button {
  overflow: hidden;
  border: 1px solid var(--border);
  border-radius: var(--radius);
  background: var(--card);
}
.swatches button.choose {
  border-style: dashed;
}
.swatches button:hover {
  border-color: rgba(var(--dbx-primary-rgb), 0.3);
}
.swatches button:focus-visible {
  outline: 2px solid var(--foreground);
  outline-offset: 3px;
}
.swatches button[aria-pressed="true"] {
  border: 1px solid rgba(var(--dbx-primary-rgb), 0.5);
  font-weight: 600;
}
.swatches button[aria-pressed="true"] .caption {
  background-color: rgba(var(--dbx-primary-rgb), 0.08);
}
.sample {
  display: flex;
  height: 48px;
}
.caption {
  display: flex;
  justify-content: center;
  gap: 5px;
  align-items: center;
  min-height: 27px;
  padding: 3px 6px;
  font-size: 12px;
}
.controls {
  display: grid;
  grid-template-columns: minmax(145px, 29%) 1fr;
  align-items: center;
  gap: 18px;
}
.preview {
  position: relative;
  isolation: isolate;
  overflow: hidden;
  border: 1px solid var(--border);
  border-radius: var(--radius);
  padding: 14px;
  background: var(--background-solid, var(--background));
}
@container (max-width: 640px) {
  .swatches {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}
@container (max-width: 460px) {
  .controls {
    grid-template-columns: 1fr;
    gap: 8px;
  }
}
</style>

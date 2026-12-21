<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref } from 'vue'
import { capture } from '../analytics/analytics'
import type { FogMode } from '../hex/fogEdits'
import { BRUSH_LIMITS, BRUSH_TOOLS, DM_TOOLS, useHexMapStore, type DmTool } from '../stores/hexMap'
import MapHistory from './MapHistory.vue'
import RoadOptions from './RoadOptions.vue'
import { TERRAIN_COLORS, TERRAIN_IDS, TERRAIN_LABELS, type TerrainId } from '../terrain/terrain'

const store = useHexMapStore()

const TOOL_LABELS: Readonly<Record<DmTool, string>> = {
  select: 'select',
  paint: 'paint terrain',
  fog: 'fog',
  road: 'road',
  river: 'river',
}

// Counted when a tool is picked, never per stroke or hex it is used on.
const pickTool = (tool: DmTool): void => {
  if (tool === store.dmTool) return
  store.setDmTool(tool)
  if (store.dmTool === tool) capture('tool_used', { tool })
}

const historyOpen = ref(false)
const outcome = ref('')
let clearOutcome: ReturnType<typeof setTimeout> | undefined

const undoKey = (): string => (navigator.platform.includes('Mac') ? 'Cmd+Z' : 'Ctrl+Z')

const onRewound = async (point: string): Promise<void> => {
  clearTimeout(clearOutcome)
  outcome.value = ''
  await nextTick()
  outcome.value = `Map rewound to ${point}. ${undoKey()} undoes it.`
  clearOutcome = setTimeout(() => (outcome.value = ''), 5000)
}

onBeforeUnmount(() => clearTimeout(clearOutcome))

const FOG_MODES: readonly FogMode[] = ['reveal', 'hide']

const onBrush = (event: Event): void => {
  store.setBrushSize(Number((event.target as HTMLInputElement).value))
}

const SWATCHES = Object.fromEntries(
  TERRAIN_IDS.map((id) => [id, TERRAIN_COLORS[id].toHexString()]),
) as Readonly<Record<TerrainId, string>>
</script>

<template>
  <div v-if="store.may('mapTools')" class="dm-toolbar" role="toolbar" aria-label="DM tools">
    <div class="tools">
      <button
        v-for="tool in DM_TOOLS"
        :key="tool"
        type="button"
        :class="{ here: store.dmTool === tool }"
        :aria-pressed="store.dmTool === tool"
        @click="pickTool(tool)"
      >
        {{ TOOL_LABELS[tool] }}
      </button>
      <template v-if="store.may('rewind')">
        <span class="divider" aria-hidden="true" />
        <button
          type="button"
          class="history"
          aria-haspopup="dialog"
          title="Go back to an earlier point in the map's history"
          @click="historyOpen = true"
        >
          History
        </button>
      </template>
    </div>
    <MapHistory v-if="store.may('rewind')" v-model="historyOpen" @rewound="onRewound" />
    <span class="sr-only" role="status">{{ outcome }}</span>

    <label v-if="BRUSH_TOOLS.has(store.dmTool)" class="brush">
      <span>brush</span>
      <input
        :value="store.brushSize"
        type="range"
        :min="BRUSH_LIMITS.min"
        :max="BRUSH_LIMITS.max"
        :step="BRUSH_LIMITS.step"
        @input="onBrush"
      />
      <span class="value">{{ store.brushSize }}</span>
    </label>

    <div v-if="store.dmTool === 'fog'" class="fog-modes" role="group" aria-label="fog brush">
      <button
        v-for="mode in FOG_MODES"
        :key="mode"
        type="button"
        :class="{ here: store.fogMode === mode }"
        :aria-pressed="store.fogMode === mode"
        @click="store.setFogMode(mode)"
      >
        {{ mode }}
      </button>
      <button
        type="button"
        :class="{ here: store.revealed }"
        :aria-pressed="store.revealed"
        title="lift the fog off the whole map for the players"
        @click="store.setRevealed(!store.revealed)"
      >
        reveal map
      </button>
    </div>
    <RoadOptions v-if="store.dmTool === 'road' || store.dmTool === 'river'" />
    <div v-if="store.dmTool === 'paint'" class="paint" role="radiogroup" aria-label="terrain">
      <button
        v-for="id in TERRAIN_IDS"
        :key="id"
        type="button"
        role="radio"
        class="swatch"
        :class="{ here: store.paintTerrain === id }"
        :aria-checked="store.paintTerrain === id"
        :title="TERRAIN_LABELS[id]"
        @click="store.setPaintTerrain(id)"
      >
        <span class="chip" :style="{ background: SWATCHES[id] }" />
        {{ TERRAIN_LABELS[id] }}
      </button>
    </div>
  </div>
</template>

<style scoped>
/* Centred in the band between the panel column and the minimap. */
.dm-toolbar {
  position: absolute;
  bottom: calc(12px + var(--consent-reserve, 0px));
  left: calc(var(--dock-reserve) + (100% - var(--dock-reserve) - var(--minimap-reserve)) / 2);
  translate: -50% 0;
  box-sizing: border-box;
  width: max-content;
  max-width: calc(100% - var(--dock-reserve) - var(--minimap-reserve));
  z-index: 10;
  display: grid;
  gap: 6px;
  justify-items: center;
  padding: 6px 8px;
  border: 1px solid var(--line);
  border-radius: 8px;
  background: color-mix(in srgb, var(--surface-raised) 88%, transparent);
  color: var(--ink);
  font-size: 0.78rem;
}

.tools {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 4px;
}

button {
  padding: 4px 10px;
  border: 1px solid var(--line);
  border-radius: 6px;
  background: var(--surface);
  color: var(--ink-dim);
  font: inherit;
  cursor: pointer;
}

button:hover {
  border-color: #7aa2c8;
}

button:focus-visible {
  outline: 2px solid var(--accent, #7aa2c8);
  outline-offset: 1px;
}

.divider {
  align-self: stretch;
  margin-inline: 2px;
  width: 1px;
  background: var(--line);
}

button.here {
  border-color: #7aa2c8;
  color: var(--ink);
  background: color-mix(in srgb, #7aa2c8 25%, var(--surface));
}

.brush {
  display: flex;
  gap: 8px;
  align-items: center;
}

.fog-modes {
  display: flex;
  gap: 4px;
}

.value {
  min-width: 1ch;
  font-variant-numeric: tabular-nums;
}

.paint {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  justify-content: center;
  max-width: 100%;
}

.swatch {
  display: flex;
  gap: 6px;
  align-items: center;
  padding: 3px 8px;
}

.chip {
  width: 10px;
  height: 10px;
  border: 1px solid var(--line);
  border-radius: 2px;
}

/* A tablet's band is too narrow beside the minimap: the toolbar rises above
   it and centres between the column and the right edge. */
@media (min-width: 721px) and (max-width: 1023px) {
  .dm-toolbar {
    bottom: calc(1rem + 176px + 0.5rem + var(--consent-reserve, 0px));
    left: calc(var(--dock-reserve) + (100% - var(--dock-reserve) - 1rem) / 2);
    max-width: calc(100% - var(--dock-reserve) - 1rem);
  }
}

/* No minimap on a phone, and an open panel covers the toolbar. */
@media (max-width: 720px) {
  .dm-toolbar {
    left: 50%;
    max-width: calc(100% - 24px);
  }
}
</style>

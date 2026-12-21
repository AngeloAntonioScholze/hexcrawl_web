<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { useHexMapStore } from '../stores/hexMap'
import { clockName, lowerFirst, summarize, whoName, type JournalEntry } from '../stores/journal'
import { useSessionStore } from '../stores/session'
import { clockAt } from '../time/clock'
import PopupDialog from './PopupDialog.vue'

const props = defineProps<{ confirmTarget?: string | null }>()

const emit = defineEmits<{ rewound: [point: string] }>()

const open = defineModel<boolean>({ required: true })

const WINDOW = 100

const store = useHexMapStore()
const session = useSessionStore()

const direct = computed(() => props.confirmTarget !== undefined)
const listOpen = computed({
  get: () => open.value && !direct.value,
  set: (value) => {
    if (!value) open.value = false
  },
})

const confirming = ref(false)
const selected = ref('')
const start = ref(0)
const shown = ref(WINDOW)
const list = ref<HTMLElement>()
const keep = ref<HTMLButtonElement>()
const rewindButton = ref<HTMLButtonElement>()

const names = computed(() => {
  const map = new Map<string, string>()
  for (const one of [...store.items, ...store.merchants, ...store.entities])
    map.set(one.id, one.name)
  return (id: string): string | undefined => map.get(id)
})

interface Group {
  turn: number
  newest: number
  oldest: number
  /** The oldest entry's id: stays put while newer entries join the group. */
  key: string
}

// Newest first: index 0 is the entry the map stands at.
const model = computed(() => {
  const entries = [...store.journal].reverse()
  const byId = new Map<string, number>()
  const groupOf: number[] = []
  const groups: Group[] = []
  const days: { day: number; first: number }[] = []
  entries.forEach((entry, index) => {
    byId.set(entry.id, index)
    const last = groups[groups.length - 1]
    if (last && last.turn === entry.turn) {
      last.oldest = index
      last.key = entry.id
    } else groups.push({ turn: entry.turn, newest: index, oldest: index, key: entry.id })
    groupOf.push(groups.length - 1)
    const day = clockAt(entry.turn).day
    if (days[days.length - 1]?.day !== day) days.push({ day, first: index })
  })
  const find = (id: string): JournalEntry | undefined => {
    const at = byId.get(id)
    return at === undefined ? undefined : entries[at]
  }
  const lines = new Map<number, string>()
  const line = (index: number): string => {
    let text = lines.get(index)
    if (text === undefined) {
      text = summarize(entries[index], names.value, find)
      lines.set(index, text)
    }
    return text
  }
  const groupByKey = new Map(groups.map((one) => [one.key, one]))
  return { entries, byId, groupOf, groups, groupByKey, days, line }
})

type Row = { kind: 'header'; group: number; continued: boolean } | { kind: 'entry'; index: number }

const rows = computed((): Row[] => {
  const { entries, groupOf, groups } = model.value
  const out: Row[] = []
  const end = Math.min(entries.length, start.value + shown.value)
  let last = -1
  for (let index = start.value; index < end; index++) {
    const group = groupOf[index]
    if (group !== last) {
      out.push({ kind: 'header', group, continued: index !== groups[group].newest })
      last = group
    }
    out.push({ kind: 'entry', index })
  }
  return out
})

const hasOlder = computed(() => start.value + shown.value < model.value.entries.length)
const multiDay = computed(() => model.value.days.length >= 2)
const jumpDay = computed(() => {
  const entry = model.value.entries[start.value]
  return entry ? clockAt(entry.turn).day : 0
})

const mac = (): boolean => typeof navigator !== 'undefined' && navigator.platform.includes('Mac')
const undoKey = (): string => (mac() ? 'Cmd+Z' : 'Ctrl+Z')

const timeFormat = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' })
const dateFormat = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' })

const timeLabel = (at: number): string => {
  const date = new Date(at)
  return date.toDateString() === new Date().toDateString()
    ? timeFormat.format(date)
    : dateFormat.format(date)
}
const timeTitle = (at: number): string => new Date(at).toLocaleString()

const countText = (n: number): string => `${n.toLocaleString()} ${n === 1 ? 'change' : 'changes'}`
const later = (k: number): string =>
  `${k} later ${k === 1 ? 'change stays' : 'changes stay'} in the history.`

const whoOf = (index: number): string => whoName(model.value.entries[index].who, names.value)

const entryName = (index: number): string => {
  const entry = model.value.entries[index]
  const n = entry.changes.length
  const base = `${timeLabel(entry.at)}, ${whoOf(index)}: ${model.value.line(index)}`
  return n > 1 ? `${base}, ${n} changes` : base
}

const headerKey = (group: number): string => `h:${model.value.groups[group].key}`

const headerName = (group: number): string => {
  const { turn } = model.value.groups[group]
  return `Start of ${lowerFirst(clockName(turn))}, turn ${turn}`
}

interface Choice {
  target: string | null
  phrase: string
  later: number
  newest: boolean
}

const choiceFor = (target: string | null): Choice | null => {
  const { entries, byId, line } = model.value
  if (target === null) {
    return { target, phrase: 'the start of the history', later: entries.length, newest: false }
  }
  const index = byId.get(target)
  if (index === undefined) return null
  return {
    target,
    phrase: `just after "${line(index)}" (${lowerFirst(clockName(entries[index].turn))})`,
    later: index,
    newest: index === 0,
  }
}

const choice = computed((): Choice | null => {
  if (direct.value) return choiceFor(props.confirmTarget ?? null)
  const { entries, groupByKey, byId } = model.value
  if (selected.value.startsWith('h:')) {
    const group = groupByKey.get(selected.value.slice(2))
    if (!group) return null
    const below = entries[group.oldest + 1]
    return {
      target: below?.id ?? null,
      phrase: `the start of ${lowerFirst(clockName(group.turn))}`,
      later: group.oldest + 1,
      newest: false,
    }
  }
  if (selected.value.startsWith('e:')) {
    const id = selected.value.slice(2)
    return byId.has(id) ? choiceFor(id) : null
  }
  return null
})

const summaryLine = computed(() => {
  const one = choice.value
  if (!one) return 'Pick a change or the start of a turn to rewind to.'
  if (one.newest) return 'The map is already at this point.'
  return `Restores the map to ${one.phrase}.`
})

const canRewind = computed(() => choice.value !== null && !choice.value.newest)

const confirmable = computed(() => choice.value !== null && !choice.value.newest)

const hosting = computed(() => session.role === 'host')

const focusFirst = (): void => {
  void nextTick(() => list.value?.querySelector<HTMLInputElement>('input[type="radio"]')?.focus())
}

const reset = (): void => {
  selected.value = ''
  start.value = 0
  shown.value = WINDOW
}

let opener: HTMLElement | null = null
let rewinding = false

watch(
  open,
  (isOpen) => {
    if (!isOpen) {
      confirming.value = false
      return
    }
    reset()
    opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    if (direct.value) {
      if (confirmable.value) {
        confirming.value = true
        void nextTick(() => keep.value?.focus())
      } else open.value = false
    } else focusFirst()
  },
  { immediate: true },
)

watch(confirming, (isOpen) => {
  if (isOpen) {
    void nextTick(() => keep.value?.focus())
    return
  }
  if (direct.value) open.value = false
  else if (open.value && !rewinding) void nextTick(() => rewindButton.value?.focus())
})

const ask = (): void => {
  if (canRewind.value) confirming.value = true
}

const rewind = async (): Promise<void> => {
  const one = choice.value
  if (!one) return
  const before = store.journal.length
  store.rewindTo(one.target)
  const made = store.journal.length > before ? store.journal[store.journal.length - 1] : undefined
  if (made?.cause !== 'rewind') {
    confirming.value = false
    return
  }
  const said = summarize(made, names.value, (id) => store.journal.find((entry) => entry.id === id))
  const point = said.startsWith('Rewound to ') ? said.slice('Rewound to '.length) : 'the map'
  // Confirm closes first so focus has somewhere to land before the list closes too.
  rewinding = true
  confirming.value = false
  await nextTick()
  open.value = false
  await nextTick()
  rewinding = false
  if (opener?.isConnected) opener.focus()
  emit('rewound', point)
}

const toTop = (): void => {
  if (list.value) list.value.scrollTop = 0
}

const older = (): void => {
  shown.value += WINDOW
}

const backToNow = (): void => {
  start.value = 0
  shown.value = WINDOW
  toTop()
  focusFirst()
}

const jump = (event: Event): void => {
  const day = Number((event.target as HTMLSelectElement).value)
  const found = model.value.days.find((one) => one.day === day)
  if (!found) return
  start.value = found.first
  shown.value = WINDOW
  void nextTick(toTop)
  focusFirst()
}
</script>

<template>
  <PopupDialog v-model="listOpen" title="Map history">
    <p v-if="model.entries.length === 0" class="empty">
      No changes yet. Orders, edits and turns show up here as you make them.
    </p>
    <template v-else>
      <div class="controls">
        <span class="count">{{ countText(model.entries.length) }}</span>
        <label v-if="multiDay" class="jump">
          <span>Jump to</span>
          <select :value="jumpDay" @change="jump">
            <option v-for="one in model.days" :key="one.day" :value="one.day">
              Day {{ one.day }}
            </option>
          </select>
        </label>
      </div>
      <div ref="list" class="list" role="radiogroup" aria-label="Map history">
        <div class="spine">
          <button v-if="start > 0" type="button" class="paging" @click="backToNow">
            Back to now
          </button>
          <div v-else class="row now">
            <span class="mark now-mark" aria-hidden="true" />
            <span class="label">Now</span>
            <span class="meta">{{ clockName(store.turn) }}</span>
          </div>
          <template
            v-for="row in rows"
            :key="row.kind === 'header' ? headerKey(row.group) : `e:${model.entries[row.index].id}`"
          >
            <label
              v-if="row.kind === 'header'"
              class="row header"
              :class="{ checked: selected === headerKey(row.group) }"
            >
              <span class="mark hex" aria-hidden="true" />
              <span class="label">{{ clockName(model.groups[row.group].turn) }}</span>
              <span class="meta turn">{{
                row.continued ? '(continued)' : `turn ${model.groups[row.group].turn}`
              }}</span>
              <span class="meta start">start of turn</span>
              <input
                v-model="selected"
                type="radio"
                name="map-history"
                :value="headerKey(row.group)"
                :aria-label="headerName(row.group)"
              />
            </label>
            <label
              v-else
              class="row entry"
              :class="{
                checked: selected === `e:${model.entries[row.index].id}`,
                rewind: model.entries[row.index].cause === 'rewind',
              }"
              :title="timeTitle(model.entries[row.index].at)"
            >
              <span
                v-if="model.entries[row.index].cause === 'rewind'"
                class="mark undo"
                aria-hidden="true"
                >↺</span
              >
              <span v-else class="mark dot" aria-hidden="true" />
              <span class="meta time">{{ timeLabel(model.entries[row.index].at) }}</span>
              <span class="meta who">{{ whoOf(row.index) }}</span>
              <span class="summary" :title="model.line(row.index)">{{
                model.line(row.index)
              }}</span>
              <span v-if="model.entries[row.index].changes.length > 1" class="meta n">{{
                `${model.entries[row.index].changes.length} changes`
              }}</span>
              <input
                v-model="selected"
                type="radio"
                name="map-history"
                :value="`e:${model.entries[row.index].id}`"
                :aria-label="entryName(row.index)"
              />
            </label>
          </template>
          <button v-if="hasOlder" type="button" class="paging" @click="older">
            Show older changes
          </button>
        </div>
      </div>
    </template>
    <div class="footer">
      <p v-if="model.entries.length > 0" class="summary-line" aria-live="polite">
        <span class="line">{{ summaryLine }}</span>
        <span v-if="choice && !choice.newest" class="line">{{ later(choice.later) }}</span>
      </p>
      <div class="actions">
        <button type="button" @click="open = false">
          {{ model.entries.length === 0 ? 'Close' : 'Cancel' }}
        </button>
        <button
          v-if="model.entries.length > 0"
          ref="rewindButton"
          type="button"
          class="danger"
          :disabled="!canRewind"
          @click="ask"
        >
          Rewind map
        </button>
      </div>
    </div>
  </PopupDialog>

  <PopupDialog v-model="confirming" title="Rewind the map?">
    <template v-if="choice">
      <p class="body">
        The map goes back to <strong>{{ choice.phrase }}</strong
        >.
      </p>
      <p class="body">
        {{ later(choice.later) }} {{ undoKey() }} right after undoes the rewind, or rewind again to
        the change just before it.
      </p>
      <p v-if="hosting" class="body">Players in the session see the rewound map at once.</p>
    </template>
    <div class="actions">
      <button ref="keep" type="button" @click="confirming = false">Keep the map</button>
      <button type="button" class="danger" :disabled="!confirmable" @click="rewind">
        Rewind map
      </button>
    </div>
  </PopupDialog>
</template>

<style scoped>
.empty {
  margin: 0 0 var(--space-3, 0.75rem);
  color: var(--ink-dim);
  font-size: 0.8125rem;
}

.controls {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3, 0.75rem);
  margin-bottom: var(--space-2, 0.5rem);
}

.count {
  color: var(--ink-dim);
  font-size: 0.75rem;
  font-variant-numeric: tabular-nums;
}

.jump {
  display: flex;
  align-items: center;
  gap: var(--space-2, 0.5rem);
  color: var(--ink-dim);
  font-size: 0.75rem;
}

.jump select {
  min-height: var(--control-h, 2rem);
  padding: 0 var(--space-2, 0.5rem);
  border: 1px solid var(--line-strong, #666e7d);
  border-radius: var(--radius-control, 0.25rem);
  background: var(--surface-deep, #0f1114);
  color: var(--ink);
  font: inherit;
}

.list {
  position: relative;
  max-height: min(20rem, 50vh);
  overflow-y: auto;
  overscroll-behavior: contain;
  scrollbar-width: thin;
  border: 1px solid var(--line);
  border-radius: var(--radius-tray, 0.375rem);
  background: var(--surface);
}

.spine {
  position: relative;
  padding: var(--space-1, 0.25rem) 0;
}

.spine::before {
  content: '';
  position: absolute;
  top: 0;
  bottom: 0;
  left: 1.125rem;
  width: 2px;
  background: var(--line-strong, #666e7d);
}

.row {
  position: relative;
  display: grid;
  align-items: center;
  box-sizing: border-box;
  min-height: var(--control-h, 2rem);
  margin: 0 var(--space-1, 0.25rem);
  padding: 0 var(--space-3, 0.75rem) 0 2rem;
  border-radius: var(--radius-control, 0.25rem);
  font-size: 0.8125rem;
  gap: var(--space-2, 0.5rem);
}

.now {
  grid-template-columns: 1fr auto;
  color: var(--ink);
  font-weight: 600;
}

.now .meta {
  color: var(--ink-dim);
  font-weight: 400;
}

.header {
  grid-template-columns: 1fr auto auto 1rem;
  position: sticky;
  top: 0;
  z-index: 1;
  border-bottom: 1px solid var(--line);
  border-radius: 0;
  background: var(--surface);
  font-weight: 600;
  cursor: pointer;
}

.entry {
  grid-template-columns: 3.25rem 5.5rem 1fr auto 1rem;
  cursor: pointer;
}

.entry:not(:has(.n)) {
  grid-template-columns: 3.25rem 5.5rem 1fr 1rem;
}

.meta {
  color: var(--ink-dim);
  font-size: 0.75rem;
  font-weight: 400;
  font-variant-numeric: tabular-nums;
}

.summary {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.rewind .summary {
  color: var(--accent, #7aa2c8);
  font-weight: 600;
}

.row:not(.now):hover {
  background: color-mix(in srgb, var(--accent, #7aa2c8) 8%, var(--surface));
}

.header:hover {
  background: color-mix(in srgb, var(--accent, #7aa2c8) 8%, var(--surface));
}

.row.checked {
  background: color-mix(in srgb, var(--accent, #7aa2c8) 18%, var(--surface));
  box-shadow: inset 2px 0 0 var(--accent, #7aa2c8);
}

.row.checked .meta {
  color: var(--ink);
}

.row:has(input:focus-visible) {
  outline: 2px solid var(--accent, #7aa2c8);
  outline-offset: -2px;
}

.row input {
  width: 16px;
  height: 16px;
  margin: 0;
  accent-color: var(--accent, #7aa2c8);
}

.mark {
  position: absolute;
  top: 50%;
  translate: -50% -50%;
  left: 1.125rem;
}

.dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--ink-dim);
}

.hex,
.now-mark {
  width: 10px;
  height: 10px;
  background: var(--accent, #7aa2c8);
  clip-path: polygon(25% 0, 75% 0, 100% 50%, 75% 100%, 25% 100%, 0 50%);
}

.now-mark {
  background: var(--ink);
}

.undo {
  color: var(--accent, #7aa2c8);
  font-size: 0.75rem;
  line-height: 1;
}

.paging,
.actions button {
  min-height: var(--control-h, 2rem);
  padding: 0 var(--space-3, 0.75rem);
  border: 1px solid var(--line-strong, #666e7d);
  border-radius: var(--radius-control, 0.25rem);
  background: var(--surface);
  color: var(--ink);
  font: inherit;
  font-size: 0.8125rem;
  cursor: pointer;
}

.paging {
  display: block;
  width: calc(100% - 2 * var(--space-1, 0.25rem));
  margin: var(--space-1, 0.25rem);
  position: relative;
}

.paging:hover,
.actions button:hover {
  border-color: var(--accent, #7aa2c8);
}

.paging:focus-visible,
.actions button:focus-visible,
.jump select:focus-visible {
  outline: 2px solid var(--accent, #7aa2c8);
  outline-offset: 1px;
}

.actions .danger {
  border-color: var(--danger, #e07a6a);
  color: var(--danger, #e07a6a);
  font-weight: 600;
}

.actions .danger:hover:not(:disabled) {
  border-color: var(--danger, #e07a6a);
  background: color-mix(in srgb, var(--danger, #e07a6a) 12%, var(--surface));
}

.actions .danger:focus-visible {
  outline-color: var(--danger, #e07a6a);
}

.actions .danger:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.footer {
  margin-top: var(--space-3, 0.75rem);
}

.summary-line .line {
  display: block;
}

.summary-line,
.body {
  margin: 0 0 var(--space-2, 0.5rem);
  color: var(--ink);
  font-size: 0.8125rem;
  line-height: 1.4;
}

.actions {
  display: flex;
  justify-content: flex-end;
  gap: var(--space-2, 0.5rem);
  margin-top: var(--space-2, 0.5rem);
}

@media (max-width: 720px) {
  .entry,
  .entry:not(:has(.n)) {
    grid-template-columns: auto auto 1fr 1rem;
    grid-template-areas: 'summary summary summary radio' 'time who n radio';
    min-height: 3rem;
    padding-block: var(--space-1, 0.25rem);
  }

  .entry .summary {
    grid-area: summary;
  }

  .entry input {
    grid-area: radio;
  }

  .entry .time {
    grid-area: time;
  }

  .entry .who {
    grid-area: who;
  }

  .entry .n {
    grid-area: n;
  }

  .header {
    grid-template-columns: auto 1fr 1rem;
    grid-template-areas: 'label turn radio' 'start start radio';
    min-height: 3rem;
  }

  .header .label {
    grid-area: label;
  }

  .header .turn {
    grid-area: turn;
  }

  .header .start {
    grid-area: start;
  }

  .header input {
    grid-area: radio;
  }
}
</style>

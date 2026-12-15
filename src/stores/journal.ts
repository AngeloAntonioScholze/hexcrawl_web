import type { Viewer } from '../session/permissions'
import { TERRAIN_LABELS, type TerrainId } from '../terrain/terrain'
import { clockAt, timeOfDay } from '../time/clock'
import type { Step, StepCause } from './history'

export type Json =
  null | boolean | number | string | readonly Json[] | { readonly [key: string]: Json }

/**
 * One thing a step changed, with what it was and what it became; null stands
 * for absent. Where it sits in the slot depends on the slot: a record's id and
 * field, a map's key, a set's member, a list's index.
 */
export interface JournalChange {
  target: string
  key?: string
  field?: string
  at?: number
  old: Json
  new: Json
}

/** One committed change to the game, as whoever made it made it. */
export interface JournalEntry {
  id: string
  who: Viewer
  cause: StepCause
  /** For a rewind, the entry the map went back to just after; null for the very start. */
  rewindTo?: string | null
  /** The turn the crawl stood at before the step. */
  turn: number
  at: number
  changes: readonly JournalChange[]
}

type Kind = 'records' | 'map' | 'set' | 'fog' | 'value' | 'fields' | 'list' | 'frames'

/** The store slots the journal follows, and how each is told apart; the rest is view state. */
const JOURNALED: Readonly<Record<string, Kind>> = {
  entities: 'records',
  merchants: 'records',
  items: 'records',
  resources: 'records',
  catalogOverrides: 'records',
  origins: 'map',
  queue: 'map',
  notes: 'map',
  events: 'map',
  locations: 'map',
  supplies: 'map',
  abilities: 'map',
  characters: 'map',
  terrainOverrides: 'map',
  roads: 'set',
  rivers: 'set',
  fogEdits: 'fog',
  revealed: 'value',
  playerReachCapped: 'value',
  resourceSpacing: 'value',
  turn: 'value',
  worldRadius: 'value',
  resourceChances: 'fields',
  terrain: 'fields',
  encounterOverrides: 'list',
  seats: 'list',
  frames: 'frames',
}

type JsonObject = { readonly [key: string]: Json }

export const toJson = (value: unknown): Json => {
  if (value === undefined || value === null) return null
  if (value instanceof Map) {
    return Object.fromEntries([...value].map(([key, one]) => [String(key), toJson(one)]))
  }
  if (value instanceof Set) return [...value].map(toJson)
  if (Array.isArray(value)) return value.map(toJson)
  if (typeof value === 'object') {
    const out: Record<string, Json> = {}
    for (const [key, one] of Object.entries(value)) if (one !== undefined) out[key] = toJson(one)
    return out
  }
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  return value as Json
}

export const sameJson = (a: Json, b: Json): boolean => {
  if (a === b) return true
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false
    return a.every((one, index) => sameJson(one, (b as readonly Json[])[index]))
  }
  const left = a as JsonObject
  const right = b as JsonObject
  const keys = Object.keys(left)
  return (
    keys.length === Object.keys(right).length &&
    keys.every((key) => Object.hasOwn(right, key) && sameJson(left[key], right[key]))
  )
}

type Changes = JournalChange[]

const fieldChanges = (
  base: Omit<JournalChange, 'old' | 'new' | 'field'>,
  before: Json,
  after: Json,
  into: Changes,
): void => {
  const old = (before ?? {}) as JsonObject
  const next = (after ?? {}) as JsonObject
  for (const field of new Set([...Object.keys(old), ...Object.keys(next)])) {
    const a = old[field] ?? null
    const b = next[field] ?? null
    if (!sameJson(a, b)) into.push({ ...base, field, old: a, new: b })
  }
}

const records = (target: string, before: unknown, after: unknown, into: Changes): void => {
  const was = before as readonly { id: string }[]
  const now = after as readonly { id: string }[]
  const prior = new Map(was.map((one) => [one.id, one]))
  const kept = new Set(now.map((one) => one.id))
  was.forEach((one, at) => {
    if (!kept.has(one.id)) into.push({ target, key: one.id, at, old: toJson(one), new: null })
  })
  now.forEach((one, at) => {
    const old = prior.get(one.id)
    if (old === undefined) into.push({ target, key: one.id, at, old: null, new: toJson(one) })
    else if (old !== one) fieldChanges({ target, key: one.id }, toJson(old), toJson(one), into)
  })
}

const keyed = (target: string, before: unknown, after: unknown, into: Changes): void => {
  const was = before as ReadonlyMap<string, unknown>
  const now = after as ReadonlyMap<string, unknown>
  for (const [key, old] of was) {
    if (!now.has(key)) into.push({ target, key, old: toJson(old), new: null })
  }
  for (const [key, value] of now) {
    const had = was.has(key)
    const old = was.get(key)
    if (had && Object.is(old, value)) continue
    // A list under a key, such as a caravan's stores turn by turn, only grows
    // or changes at one end, so writing it whole each time would grow the
    // journal with the square of the list.
    if (Array.isArray(old) && Array.isArray(value)) {
      splice({ target, key }, old, value, into)
      continue
    }
    const a = had ? toJson(old) : null
    const b = toJson(value)
    if (!sameJson(a, b)) into.push({ target, key, old: a, new: b })
  }
}

const members = (target: string, before: unknown, after: unknown, into: Changes): void => {
  const was = before as ReadonlySet<string>
  const now = after as ReadonlySet<string>
  for (const key of was) if (!now.has(key)) into.push({ target, key, old: true, new: null })
  for (const key of now) if (!was.has(key)) into.push({ target, key, old: null, new: true })
}

interface FogSets {
  revealed: ReadonlySet<string>
  hidden: ReadonlySet<string>
}

const fog = (target: string, before: unknown, after: unknown, into: Changes): void => {
  const was = before as FogSets
  const now = after as FogSets
  const mark = ({ revealed, hidden }: FogSets, hex: string): Json =>
    revealed.has(hex) ? 'revealed' : hidden.has(hex) ? 'hidden' : null
  const hexes = new Set([...was.revealed, ...was.hidden, ...now.revealed, ...now.hidden])
  for (const hex of hexes) {
    const old = mark(was, hex)
    const next = mark(now, hex)
    if (old !== next) into.push({ target, key: hex, old, new: next })
  }
}

const value = (target: string, before: unknown, after: unknown, into: Changes): void => {
  const old = toJson(before)
  const next = toJson(after)
  if (!sameJson(old, next)) into.push({ target, old, new: next })
}

const fields = (target: string, before: unknown, after: unknown, into: Changes): void =>
  fieldChanges({ target }, toJson(before), toJson(after), into)

const list = (target: string, before: unknown, after: unknown, into: Changes): void =>
  splice({ target }, before as readonly unknown[], after as readonly unknown[], into)

/** The one stretch of a list that changed, everything before and after it left out. */
function splice(
  base: Pick<JournalChange, 'target' | 'key'>,
  before: readonly unknown[],
  after: readonly unknown[],
  into: Changes,
): void {
  const was = before.map(toJson)
  const now = after.map(toJson)
  let start = 0
  while (start < was.length && start < now.length && sameJson(was[start], now[start])) start += 1
  let end = 0
  while (
    end < was.length - start &&
    end < now.length - start &&
    sameJson(was[was.length - 1 - end], now[now.length - 1 - end])
  ) {
    end += 1
  }
  const old = was.slice(start, was.length - end)
  const next = now.slice(start, now.length - end)
  if (old.length > 0 || next.length > 0) into.push({ ...base, at: start, old, new: next })
}

// The frames that come after a cut are worked out again by playing the turns,
// so only the ones dropped are written out in full; the ones added are counted.
const frames = (target: string, before: unknown, after: unknown, into: Changes): void => {
  const was = before as readonly unknown[]
  const now = after as readonly unknown[]
  let start = 0
  while (start < was.length && start < now.length && Object.is(was[start], now[start])) start += 1
  const dropped = was.slice(start).map(toJson)
  const added = now.length - start
  if (dropped.length > 0 || added > 0) into.push({ target, at: start, old: dropped, new: added })
}

const DIFFS: Readonly<
  Record<Kind, (target: string, before: unknown, after: unknown, into: Changes) => void>
> = { records, map: keyed, set: members, fog, value, fields, list, frames }

/** What a step changed in the journaled slots, as compact old-to-new pieces. */
export function diffStep(step: Step): JournalChange[] {
  const changes: Changes = []
  for (const name of step.slots) {
    const kind = JOURNALED[name]
    if (kind) DIFFS[kind](name, step.before[name], step.after[name], changes)
  }
  return changes
}

interface RecorderOptions {
  now?: () => number
  newId?: () => string
}

const copyWho = (who: Viewer): Viewer =>
  who.role === 'dm'
    ? { role: 'dm' }
    : { role: 'player', ...(who.plays ? { plays: [...who.plays] } : {}) }

/**
 * Turns history steps into journal entries. A step that folds into the one
 * before it replaces that one's entry, or takes it out when the two cancel, so
 * an edit burst is one entry, as it is one undo.
 */
export function createRecorder(
  read: () => readonly JournalEntry[],
  write: (next: readonly JournalEntry[]) => void,
  context: () => { who: Viewer; turn: number; rewindTo?: string | null },
  { now = Date.now, newId = () => crypto.randomUUID() }: RecorderOptions = {},
): (step: Step) => void {
  // The entry the step told before wrote, while a merged one could replace it.
  let last: string | null = null

  return (step) => {
    const journal = read()
    const tail = journal[journal.length - 1]
    const replaced = step.merged && last !== null && tail?.id === last ? tail : null
    const kept = replaced ? journal.slice(0, -1) : journal
    const changes = diffStep(step)
    if (changes.length === 0) {
      last = null
      if (replaced) write(kept)
      return
    }
    const { who, turn, rewindTo = null } = context()
    const entry: JournalEntry = {
      id: newId(),
      who: copyWho(who),
      cause: step.cause,
      ...(step.cause === 'rewind' ? { rewindTo } : {}),
      turn: replaced?.turn ?? (step.slots.includes('turn') ? Number(step.before.turn) : turn),
      at: now(),
      changes,
    }
    last = entry.id
    write([...kept, entry])
  }
}

/** Fields a record holds as null rather than leaving out; the journal writes both as null. */
const NULL_FIELDS: Readonly<Record<string, ReadonlySet<string>>> = {
  items: new Set(['weight']),
}

// The journal's own JSON is never handed to the store as it is, so nothing the
// store does later can reach back into the history.
const copy = (value: Json): unknown => {
  if (Array.isArray(value)) return value.map(copy)
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [key, one] of Object.entries(value)) out[key] = copy(one)
    return out
  }
  return value
}

const asList = (value: Json): readonly Json[] => (Array.isArray(value) ? value : [])

/** A turn frame as the store holds it: its states by entity. */
const frameOf = (value: Json): unknown => {
  const { records, states } = (value ?? {}) as JsonObject
  return {
    records: copy(records ?? []),
    states: new Map(
      Object.entries((states ?? {}) as JsonObject).map(([id, one]) => [id, copy(one)]),
    ),
  }
}

type Draft = (target: string, start: (value: unknown) => unknown) => unknown
type Row = Record<string, unknown> & { id: string }

const UNDO: Readonly<Record<Kind, (change: JournalChange, draft: Draft) => void>> = {
  records: ({ target, key, field, at, old }, draft) => {
    const list = draft(target, (value) => [...(value as Row[])]) as Row[]
    if (field !== undefined) {
      const index = list.findIndex((one) => one.id === key)
      if (index < 0) return
      const next = { ...list[index] }
      if (old === null && !NULL_FIELDS[target]?.has(field)) delete next[field]
      else next[field] = copy(old)
      list[index] = next
    } else if (old === null) {
      const index = list.findIndex((one) => one.id === key)
      if (index >= 0) list.splice(index, 1)
    } else {
      list.splice(Math.min(at ?? list.length, list.length), 0, copy(old) as Row)
    }
  },
  map: ({ target, key = '', at, old, new: next }, draft) => {
    const map = draft(target, (value) => new Map(value as ReadonlyMap<string, unknown>)) as Map<
      string,
      unknown
    >
    if (at !== undefined) {
      const list = [...((map.get(key) as readonly unknown[] | undefined) ?? [])]
      list.splice(at, asList(next).length, ...asList(old).map(copy))
      map.set(key, list)
    } else if (old === null) map.delete(key)
    else map.set(key, copy(old))
  },
  set: ({ target, key = '', old }, draft) => {
    const set = draft(target, (value) => new Set(value as ReadonlySet<string>)) as Set<string>
    if (old === null) set.delete(key)
    else set.add(key)
  },
  fog: ({ target, key = '', old }, draft) => {
    const sets = draft(target, (value) => {
      const { revealed, hidden } = value as FogSets
      return { revealed: new Set(revealed), hidden: new Set(hidden) }
    }) as { revealed: Set<string>; hidden: Set<string> }
    sets.revealed.delete(key)
    sets.hidden.delete(key)
    if (old === 'revealed') sets.revealed.add(key)
    else if (old === 'hidden') sets.hidden.add(key)
  },
  value: ({ target, old }, draft) => {
    draft(target, () => copy(old))
  },
  fields: ({ target, field = '', old }, draft) => {
    const fields = draft(target, (value) => ({ ...(value as object) })) as Record<string, unknown>
    if (old === null) delete fields[field]
    else fields[field] = copy(old)
  },
  list: ({ target, at = 0, old, new: next }, draft) => {
    const list = draft(target, (value) => [...(value as readonly unknown[])]) as unknown[]
    list.splice(at, asList(next).length, ...asList(old).map(copy))
  },
  frames: ({ target, at = 0, old }, draft) => {
    const list = draft(target, (value) => [...(value as readonly unknown[])]) as unknown[]
    list.length = Math.min(at, list.length)
    list.push(...asList(old).map(frameOf))
  },
}

/**
 * The journaled slots as they stood before every entry in `later`, worked back
 * from what they hold now by putting each change's old value back, newest
 * first. Only the slots those entries touched come back, each a fresh value
 * that keeps whatever it did not change, so the frames and records left alone
 * are the very ones the store holds.
 */
export function rewound(
  read: (slot: string) => unknown,
  later: readonly JournalEntry[],
): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  const draft: Draft = (target, start) => {
    if (!Object.hasOwn(out, target) || JOURNALED[target] === 'value') {
      out[target] = start(Object.hasOwn(out, target) ? out[target] : read(target))
    }
    return out[target]
  }
  for (let index = later.length - 1; index >= 0; index -= 1) {
    const { changes } = later[index]
    // Records taken out go back where they stood, lowest place first, once
    // every record the step added has gone again.
    const removed: JournalChange[] = []
    for (let at = changes.length - 1; at >= 0; at -= 1) {
      const change = changes[at]
      const kind = JOURNALED[change.target]
      if (!kind) continue
      if (kind === 'records' && change.field === undefined && change.new === null) {
        removed.push(change)
      } else UNDO[kind](change, draft)
    }
    removed.sort((a, b) => (a.at ?? 0) - (b.at ?? 0))
    for (const change of removed) UNDO.records(change, draft)
  }
  return out
}

/** A name for an id as the map stands now; undefined for one it no longer has. */
export type Names = (id: string) => string | undefined

const capitalise = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1)

export const lowerFirst = (text: string): string => text.charAt(0).toLowerCase() + text.slice(1)

/** The time of day and the day of a turn, as a heading reads it: "Dusk, day 4". */
export const clockName = (turn: number): string => {
  const clock = clockAt(turn)
  return `${capitalise(timeOfDay(clock))}, day ${clock.day}`
}

/** A hex key as a reader sees it, with a real minus sign: "4, −2". */
export const hexName = (key: string): string =>
  key
    .split(',')
    .map((one) => one.replace('-', '−'))
    .join(', ')

/** Who made an entry: the DM, or the first token a player plays. */
export const whoName = (who: Viewer, names: Names): string => {
  if (who.role === 'dm') return 'DM'
  const [first, ...rest] = who.plays ?? []
  const name = first === undefined ? undefined : names(first)
  if (name === undefined) return 'A player'
  return rest.length > 0 ? `${name} +${rest.length}` : name
}

const count = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`
const hexes = (n: number): string => count(n, 'hex', 'hexes')

/** Where a summary looks first: the first of these an entry changed is what its line is about. */
const HEADLINE = [
  'turn',
  'worldRadius',
  'terrain',
  'entities',
  'origins',
  'queue',
  'characters',
  'abilities',
  'supplies',
  'items',
  'merchants',
  'catalogOverrides',
  'terrainOverrides',
  'fogEdits',
  'revealed',
  'roads',
  'rivers',
  'locations',
  'events',
  'notes',
  'resources',
  'resourceChances',
  'resourceSpacing',
  'encounterOverrides',
  'seats',
  'playerReachCapped',
  'frames',
] as const

const ENTITY_FIELDS: Readonly<Record<string, string>> = {
  name: 'name',
  color: 'colour',
  pacePerTurn: 'pace',
  sight: 'sight',
  darkvision: 'darkvision',
  hidden: 'hidden',
  hostile: 'hostile',
  owner: 'owner',
  portrait: 'bust',
}

const objectName = (value: Json): string | undefined => {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  const name = (value as JsonObject).name
  return typeof name === 'string' ? name : undefined
}

const keysOf = (changes: readonly JournalChange[]): string[] => [
  ...new Set(changes.map((one) => one.key ?? '')),
]

const isEmpty = (value: Json): boolean =>
  value === null || value === '' || (Array.isArray(value) && value.length === 0)

/** Added, removed or edited, for a whole record or a list under a key. */
const shapeOf = (change: JournalChange): 'added' | 'removed' | 'edited' => {
  if (change.field !== undefined) return 'edited'
  if (isEmpty(change.old) && !isEmpty(change.new)) return 'added'
  if (isEmpty(change.new) && !isEmpty(change.old)) return 'removed'
  return 'edited'
}

const headline = (
  target: (typeof HEADLINE)[number],
  changes: readonly JournalChange[],
  names: Names,
): string => {
  const [first] = changes
  const keys = keysOf(changes)
  const nameOf = (fallback: string): string => {
    const key = first.key ?? ''
    const whole = changes.find((one) => one.key === key && one.field === undefined)
    return (
      names(key) ??
      (whole ? (objectName(whole.old) ?? objectName(whole.new)) : undefined) ??
      fallback
    )
  }
  const pick = (added: string, removed: string, edited: string): string =>
    ({ added, removed, edited })[changes.length === 1 ? shapeOf(first) : 'edited']

  switch (target) {
    case 'turn': {
      const from = Number(first.old)
      const to = Number(first.new)
      if (to < from) return `Clock wound back to ${clockName(to)}`
      return `${to - from > 1 ? 'Skipped' : 'Turn passed'} to ${clockName(to)}`
    }
    case 'worldRadius':
      return `World size ${String(first.old)} to ${String(first.new)}`
    case 'terrain':
      return changes.some((one) => one.field === 'seed')
        ? 'New world seed'
        : 'World settings changed'
    case 'entities': {
      if (keys.length > 1) return `Edited ${keys.length} entities`
      const name = nameOf('someone')
      if (first.field === undefined) {
        return first.new === null ? `Removed ${name}` : `Added ${name}`
      }
      const labels = changes.map((one) => ENTITY_FIELDS[one.field ?? ''] ?? one.field ?? '')
      const more = labels.length > 2 ? ` +${labels.length - 2}` : ''
      return `Edited ${name}: ${labels.slice(0, 2).join(', ')}${more}`
    }
    case 'origins': {
      if (keys.length > 1) return `Placed ${keys.length} entities`
      const name = nameOf('someone')
      if (first.new === null) return `Took ${name} off the map`
      const placed = first.new as JsonObject
      const hex = placed.hex ?? placed.at
      return typeof hex === 'string' ? `Placed ${name} at ${hexName(hex)}` : `Placed ${name}`
    }
    case 'queue':
      if (keys.length > 1) return `Orders for ${keys.length} entities`
      return first.new === null
        ? `Called off orders for ${nameOf('someone')}`
        : `Orders for ${nameOf('someone')}`
    case 'characters':
      return `Character sheet of ${nameOf('someone')}`
    case 'abilities':
      return `Abilities of ${nameOf('someone')}`
    case 'supplies':
      return `Supplies of ${nameOf('someone')}`
    case 'items': {
      if (keys.length > 1) return `${keys.length} items changed`
      const name = nameOf('an item')
      return pick(`Added item ${name}`, `Removed item ${name}`, `Edited item ${name}`)
    }
    case 'merchants': {
      if (keys.length > 1) return `${keys.length} merchants changed`
      const name = nameOf('a merchant')
      return pick(`Added merchant ${name}`, `Removed merchant ${name}`, `Edited merchant ${name}`)
    }
    case 'catalogOverrides':
      return 'Catalog prices changed'
    case 'terrainOverrides': {
      const painted = new Set(changes.map((one) => one.new))
      const [only] = painted
      if (painted.size === 1 && only === null) return `Cleared paint on ${hexes(changes.length)}`
      if (painted.size === 1 && typeof only === 'string' && only in TERRAIN_LABELS) {
        return `Painted ${hexes(changes.length)} ${TERRAIN_LABELS[only as TerrainId]}`
      }
      return `Painted ${hexes(changes.length)}`
    }
    case 'fogEdits': {
      const marks = new Set(changes.map((one) => one.new))
      const [only] = marks
      const n = hexes(changes.length)
      if (marks.size > 1) return `Fog edited on ${n}`
      if (only === 'revealed') return `Revealed ${n}`
      if (only === 'hidden') return `Hid ${n}`
      return `Reset fog on ${n}`
    }
    case 'revealed':
      return first.new === true ? 'Lifted the fog for players' : 'Fog back on for players'
    case 'roads':
    case 'rivers': {
      const added = changes.filter((one) => one.new === true).length
      const removed = changes.length - added
      const parts = [
        ...(added > 0 ? [`${added} added`] : []),
        ...(removed > 0 ? [`${removed} removed`] : []),
      ]
      return `${target === 'roads' ? 'Roads' : 'Rivers'}: ${parts.join(', ')}`
    }
    case 'locations':
    case 'events': {
      const what = target === 'locations' ? 'a location' : 'an event'
      const at = hexName(first.key ?? '')
      const verb = { added: 'Added', removed: 'Removed', edited: 'Edited' }[shapeOf(first)]
      return `${verb} ${what} at ${at}`
    }
    case 'notes':
      return isEmpty(first.new)
        ? `Removed the note at ${hexName(first.key ?? '')}`
        : `Note at ${hexName(first.key ?? '')}`
    case 'resources':
      return `Resources changed (${changes.length})`
    case 'resourceChances':
      return 'Resource chances changed'
    case 'resourceSpacing':
      return `Resource spacing ${String(first.old)} to ${String(first.new)}`
    case 'encounterOverrides':
      return 'Encounter tables changed'
    case 'seats':
      return 'Seats changed'
    case 'playerReachCapped':
      return first.new === true ? 'Players plan one turn ahead' : 'Players may plan past one turn'
    case 'frames':
      return 'Turn replay updated'
  }
}

/** How long a rewound-to entry's own line may be and still be quoted in the rewind's. */
const QUOTE_LIMIT = 60

/**
 * One line for an entry, as the map history lists it. `find` looks up the
 * entry a rewind went back to, so its line can say where that was.
 */
export function summarize(
  entry: JournalEntry,
  names: Names,
  find: (id: string) => JournalEntry | undefined = () => undefined,
): string {
  if (entry.cause === 'rewind') {
    if (entry.rewindTo === null) return 'Rewound to the start'
    const target = entry.rewindTo === undefined ? undefined : find(entry.rewindTo)
    if (!target) return 'Rewound the map'
    // Another rewind is named by its time alone, so a chain of them, or a
    // hand-made loop, is never followed.
    const line = target.cause === 'rewind' ? '' : summarize(target, names)
    const after = line !== '' && line.length <= QUOTE_LIMIT ? `, after "${line}"` : ''
    return `Rewound to ${clockName(target.turn)}${after}`
  }
  const target = HEADLINE.find((one) => entry.changes.some((change) => change.target === one))
  const line = target
    ? headline(
        target,
        entry.changes.filter((one) => one.target === target),
        names,
      )
    : count(entry.changes.length, 'change', 'changes')
  if (entry.cause === 'undo') return `Undo: ${line}`
  if (entry.cause === 'redo') return `Redo: ${line}`
  return line
}

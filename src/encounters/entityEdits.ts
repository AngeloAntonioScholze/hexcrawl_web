import { DEFAULT_CHARACTER } from '../entities/character'
import { defaultAbilities } from '../entities/abilities'
import type { Item } from '../entities/inventory'
import type { StepCause } from '../stores/history'
import type { Json, JournalChange, JournalEntry } from '../stores/journal'

export type EditValue = string | number | boolean | null

export type EditKind = 'field' | 'ability' | 'purse' | 'level' | 'item'

/** One hand edit to one entity, as its adventure log lists it. */
export interface EntityEdit {
  /** Unique within a journal: the entry's id and the change's place in it. */
  id: string
  entityId: string
  /** Who made it, as a role only: the seats a player plays are not for other eyes. */
  by: 'dm' | 'player'
  cause: StepCause
  /** The turn the crawl stood at before the edit. */
  turn: number
  at: number
  kind: EditKind
  /**
   * What changed. A plain entity field or an ability by its name, 'purse' or
   * 'level'; for an item 'item' when it came or went (old or new is then its
   * quantity, null for absent) or the item's own field, such as 'quantity'.
   */
  field: string
  /** The item's name, for an inventory edit. */
  item?: string
  old: EditValue
  new: EditValue
}

/** Entity fields that are not hand edits: an id and a kind never change. */
const NOT_EDITS = new Set(['id', 'kind'])

const scalar = (value: Json | undefined): EditValue =>
  value === undefined || (typeof value === 'object' && value !== null) ? null : value

type Held = { ownerId: string; name: string; quantity: number }

const isRecord = (value: Json | undefined): value is { readonly [key: string]: Json } =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const heldFrom = (record: { readonly [key: string]: Json }): Held => ({
  ownerId: String(record.ownerId),
  name: String(record.name),
  quantity: Number(record.quantity),
})

/**
 * Who holds each item field edit's item, what it is called and how many, as it
 * stood just after the edit, worked back from the items as they stand now: an
 * edit to a field names none of them.
 */
function holdersOfEdits(
  journal: readonly JournalEntry[],
  items: readonly Item[],
): Map<string, Held> {
  const held = new Map<string, Held>(items.map((one) => [one.id, one]))
  const found = new Map<string, Held>()
  for (let at = journal.length - 1; at >= 0; at--) {
    const changes = journal[at].changes
    for (let n = changes.length - 1; n >= 0; n--) {
      const change = changes[n]
      if (change.target !== 'items' || change.key === undefined) continue
      if (change.field === undefined) {
        if (isRecord(change.old)) held.set(change.key, heldFrom(change.old))
        else held.delete(change.key)
        continue
      }
      const now = held.get(change.key)
      if (!now) continue
      found.set(`${at}:${n}`, now)
      if (change.field === 'ownerId' || change.field === 'name' || change.field === 'quantity') {
        const was = change.field === 'quantity' ? Number(change.old) : String(change.old)
        held.set(change.key, { ...now, [change.field]: was })
      }
    }
  }
  return found
}

type Row = Omit<EntityEdit, 'id' | 'by' | 'cause' | 'turn' | 'at'>

function rowsOf(change: JournalChange, holder: Held | undefined): Row[] {
  const key = change.key
  if (key === undefined) return []

  if (change.target === 'entities') {
    if (change.field === undefined || NOT_EDITS.has(change.field)) return []
    return [
      {
        entityId: key,
        kind: 'field',
        field: change.field,
        old: scalar(change.old),
        new: scalar(change.new),
      },
    ]
  }

  if (change.target === 'abilities' || change.target === 'characters') {
    const defaults: Readonly<Record<string, number>> =
      change.target === 'abilities' ? { ...defaultAbilities() } : { ...DEFAULT_CHARACTER }
    const was = isRecord(change.old) ? change.old : defaults
    const now = isRecord(change.new) ? change.new : defaults
    return Object.keys(defaults)
      .filter((field) => (was[field] ?? defaults[field]) !== (now[field] ?? defaults[field]))
      .map((field) => ({
        entityId: key,
        kind: change.target === 'abilities' ? ('ability' as const) : (field as 'purse' | 'level'),
        field,
        old: scalar(was[field] ?? defaults[field]),
        new: scalar(now[field] ?? defaults[field]),
      }))
  }

  if (change.target !== 'items') return []

  if (change.field === undefined) {
    const added = isRecord(change.new)
    const record = added ? change.new : change.old
    if (!isRecord(record)) return []
    const one = heldFrom(record)
    return [
      {
        entityId: one.ownerId,
        kind: 'item',
        field: 'item',
        item: one.name,
        old: added ? null : one.quantity,
        new: added ? one.quantity : null,
      },
    ]
  }

  if (!holder) return []
  if (change.field === 'ownerId') {
    // The item changed hands whole: it left one holder and joined the other.
    const row = { kind: 'item', field: 'item', item: holder.name } as const
    return [
      { ...row, entityId: String(change.old), old: holder.quantity, new: null },
      { ...row, entityId: String(change.new), old: null, new: holder.quantity },
    ]
  }
  return [
    {
      entityId: holder.ownerId,
      kind: 'item',
      field: change.field,
      item: holder.name,
      old: scalar(change.old),
      new: scalar(change.new),
    },
  ]
}

/**
 * The hand edits in a journal as per-entity rows, oldest first. Followed:
 * entity fields (name, owner, colour, hidden, hostile, pace, sight, darkvision,
 * portrait), ability scores, purse and level (a character's first edit is read
 * against the defaults it stood at), and the items an entity holds (added,
 * removed, any field of one). Left out: an entity coming or going, orders,
 * moves, the turn, and everything that is not about one entity. `items` are the
 * items as they stand now, so an edit to an item that predates the journal
 * still finds its holder.
 */
export function entityEdits(
  journal: readonly JournalEntry[],
  items: readonly Item[],
): EntityEdit[] {
  const holders = holdersOfEdits(journal, items)
  return journal.flatMap((entry, at) =>
    entry.changes.flatMap((change, n) =>
      rowsOf(change, holders.get(`${at}:${n}`)).map((row, part) => ({
        id: `${entry.id}:${n}:${part}`,
        by: entry.who.role,
        cause: entry.cause,
        turn: entry.turn,
        at: entry.at,
        ...row,
      })),
    ),
  )
}

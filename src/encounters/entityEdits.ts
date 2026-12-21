import { DEFAULT_CHARACTER } from '../entities/character'
import { defaultAbilities } from '../entities/abilities'
import type { Entity } from '../entities/entity'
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

const editsOfEntries = (
  journal: readonly JournalEntry[],
  items: readonly Item[],
): EntityEdit[][] => {
  const holders = holdersOfEdits(journal, items)
  return journal.map((entry, at) =>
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

// The journal and items are replaced, never written to, so the last answer
// stands while both are the same lists: the log asks once per entity shown.
let last: {
  journal: readonly JournalEntry[]
  items: readonly Item[]
  byEntry: EntityEdit[][]
  all: EntityEdit[]
} | null = null

const memoised = (journal: readonly JournalEntry[], items: readonly Item[]) => {
  if (last?.journal !== journal || last.items !== items) {
    const byEntry = editsOfEntries(journal, items)
    last = { journal, items, byEntry, all: byEntry.flat() }
  }
  return last
}

/**
 * The hand edits in a journal as per-entity rows, oldest first. Followed:
 * entity fields (name, owner, colour, hidden, hostile, pace, sight, darkvision,
 * portrait), ability scores, purse and level (a character's first edit is read
 * against the defaults it stood at), and the items an entity holds (added,
 * removed, any field of one). Left out: an entity coming or going, orders,
 * moves, the turn, and everything that is not about one entity. `items` are the
 * items as they stand now, so an edit to an item that predates the journal
 * still finds its holder. The answer is shared between calls: never write to it.
 */
export function entityEdits(
  journal: readonly JournalEntry[],
  items: readonly Item[],
): readonly EntityEdit[] {
  return memoised(journal, items).all
}

/** An entity's owner and hidden flag as the journal holds them; null while it is absent. */
type Standing = { owner: Json; hidden: Json } | null

const seenByPlayers = (standing: Standing | undefined): boolean =>
  !!standing && standing.owner === 'player' && standing.hidden !== true

interface Sight {
  /** The entities players could see both before and after the entry. */
  through: Set<string>
  /** The entities players could see after it. */
  after: Set<string>
}

/**
 * For each journal entry, who players could see around it, worked back from
 * the entities as they stand now. Only the entities players see now are
 * followed: the others' edits are not sent anyway.
 */
function playerSightOfEntries(
  journal: readonly JournalEntry[],
  entities: readonly Entity[],
): Sight[] {
  const standing = new Map<string, Standing>(
    entities
      .filter((one) => one.owner === 'player' && !one.hidden)
      .map((one) => [one.id, { owner: one.owner, hidden: one.hidden }]),
  )
  const seenNow = (): Set<string> =>
    new Set([...standing].filter(([, one]) => seenByPlayers(one)).map(([id]) => id))
  const sight: Sight[] = new Array(journal.length)
  for (let at = journal.length - 1; at >= 0; at--) {
    const after = seenNow()
    const changes = journal[at].changes
    for (let n = changes.length - 1; n >= 0; n--) {
      const { target, key, field, old } = changes[n]
      const now = key === undefined ? undefined : standing.get(key)
      if (target !== 'entities' || key === undefined || now === undefined) continue
      if (field === undefined) {
        standing.set(key, isRecord(old) ? { owner: old.owner, hidden: old.hidden ?? null } : null)
      } else if (now && (field === 'owner' || field === 'hidden')) {
        standing.set(key, { ...now, [field]: old })
      }
    }
    const before = seenNow()
    sight[at] = { through: new Set([...after].filter((id) => before.has(id))), after }
  }
  return sight
}

/** An edit that takes an entity into the players' sight: they may read it once there. */
const bringsIntoSight = (edit: EntityEdit): boolean =>
  edit.kind === 'field' && (edit.field === 'owner' || edit.field === 'hidden')

/**
 * The edits players may read, oldest first: those to entities they see now,
 * made up to `turn` while the entity was theirs and shown, both before and
 * after the edit. An edit that handed it to them or showed it counts once it
 * is theirs and shown. Edits from while it was the DM's or hidden (old names,
 * item notes) stay out. The rows are copies, free to send.
 */
export function playerEntityEdits(
  journal: readonly JournalEntry[],
  items: readonly Item[],
  entities: readonly Entity[],
  turn: number,
): EntityEdit[] {
  const { byEntry } = memoised(journal, items)
  const sight = playerSightOfEntries(journal, entities)
  return byEntry.flatMap((edits, at) =>
    journal[at].turn > turn
      ? []
      : edits
          .filter((one) =>
            (bringsIntoSight(one) ? sight[at].after : sight[at].through).has(one.entityId),
          )
          .map((one) => ({ ...one })),
  )
}

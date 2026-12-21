import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it } from 'vitest'
import { flatTiles } from '../session/snapshotFixture'
import { useHexMapStore } from '../stores/hexMap'
import type { JournalEntry } from '../stores/journal'
import { entityEdits, playerEntityEdits } from './entityEdits'

type Store = ReturnType<typeof useHexMapStore>

const setup = (): Store => {
  setActivePinia(createPinia())
  const store = useHexMapStore()
  store.setTiles(flatTiles(6))
  return store
}

const edits = (store: Store, id: string) =>
  entityEdits(store.journal, store.items).filter((one) => one.entityId === id)

beforeEach(() => {
  setActivePinia(createPinia())
})

describe('entityEdits', () => {
  it('is empty for an empty journal', () => {
    expect(entityEdits([], [])).toEqual([])
  })

  it('reads a plain field edit, with who and when', () => {
    const store = setup()
    const id = store.entities[0].id
    const spy = store.addEntity('spy', 'npc', 'dm')!.id
    store.renameEntity(id, 'heroes')
    store.setEntityHostile(spy, true)

    expect(edits(store, id)).toEqual([
      expect.objectContaining({
        kind: 'field',
        field: 'name',
        old: 'the party',
        new: 'heroes',
        by: 'dm',
        turn: 0,
      }),
    ])
    expect(edits(store, spy)).toEqual([
      expect.objectContaining({ kind: 'field', field: 'hostile', old: false, new: true }),
    ])
  })

  it('reads the first ability edit against the default scores', () => {
    const store = setup()
    const id = store.entities[0].id
    store.setAbility(id, 'strength', 15)
    store.advanceTurn()
    store.setAbility(id, 'strength', 17)

    expect(edits(store, id)).toEqual([
      expect.objectContaining({ kind: 'ability', field: 'strength', old: 10, new: 15, turn: 0 }),
      expect.objectContaining({ kind: 'ability', field: 'strength', old: 15, new: 17, turn: 1 }),
    ])
  })

  it('reads purse and level against the defaults, one row per field', () => {
    const store = setup()
    const id = store.entities[0].id
    store.setPurse(id, 50)
    store.setLevel(id, 4)

    expect(edits(store, id)).toEqual([
      expect.objectContaining({ kind: 'purse', field: 'purse', old: 0, new: 50 }),
      expect.objectContaining({ kind: 'level', field: 'level', old: 1, new: 4 }),
    ])
  })

  it('reads items added, changed and removed, under the entity that holds them', () => {
    const store = setup()
    const id = store.entities[0].id
    const rope = store.addItem(id, { name: 'rope', quantity: 2 })!
    store.editItem(rope.id, { quantity: 3 })
    store.removeItem(rope.id)

    expect(edits(store, id)).toEqual([
      expect.objectContaining({ kind: 'item', field: 'item', item: 'rope', old: null, new: 2 }),
      expect.objectContaining({ kind: 'item', field: 'quantity', item: 'rope', old: 2, new: 3 }),
      expect.objectContaining({ kind: 'item', field: 'item', item: 'rope', old: 3, new: null }),
    ])
  })

  it('finds the holder of an item that predates the journal', () => {
    const store = setup()
    const id = store.entities[0].id
    const rope = store.addItem(id, { name: 'rope', quantity: 2 })!
    const journal = store.journal.slice(1)
    store.editItem(rope.id, { quantity: 3 })

    expect(entityEdits([...journal, ...store.journal.slice(1)], store.items)).toEqual([
      expect.objectContaining({ entityId: id, item: 'rope', field: 'quantity', old: 2, new: 3 }),
    ])
  })

  it('follows a transfer to both holders', () => {
    const store = setup()
    const hero = store.entities[0].id
    const caravan = store.addEntity('wagons', 'caravan', 'dm')!.id
    store.selectEntity(caravan)
    store.select({ q: 0, r: 0 })
    store.selectEntity(hero)
    store.select({ q: 0, r: 0 })
    store.advanceTurn()
    const rope = store.addItem(hero, { name: 'rope', quantity: 2 })!
    store.transferItem(rope.id, caravan, 1)

    expect(edits(store, hero).at(-1)).toMatchObject({
      item: 'rope',
      field: 'quantity',
      old: 2,
      new: 1,
    })
    expect(edits(store, caravan).at(-1)).toMatchObject({ item: 'rope', old: null, new: 1 })
  })

  it('leaves out an entity coming, orders, moves and turns', () => {
    const store = setup()
    store.addEntity('scouts', 'npc', 'dm')
    store.select({ q: 0, r: 0 })
    store.select({ q: 3, r: 0 })
    store.advanceTurn()

    expect(entityEdits(store.journal, store.items)).toEqual([])
  })

  it('names a player only by role and gives every row its own id', () => {
    const store = setup()
    const id = store.entities[0].id
    store.assignEntity(id, 'Mira')
    store.actAs(store.playerViewer('Mira'), () => store.setPurse(id, 5))

    const rows = edits(store, id)
    expect(rows.at(-1)).toMatchObject({ by: 'player', field: 'purse' })
    expect(JSON.stringify(rows)).not.toContain('plays')
    expect(new Set(rows.map((one) => one.id)).size).toBe(rows.length)
  })

  it('reads an undo as the edit the other way round', () => {
    const store = setup()
    const id = store.entities[0].id
    store.setPurse(id, 5)
    store.undo()

    expect(edits(store, id).map((one) => [one.cause, one.old, one.new])).toEqual([
      ['action', 0, 5],
      ['undo', 5, 0],
    ])
  })

  it('gives the same answer while the journal and items stand', () => {
    const store = setup()
    const id = store.entities[0].id
    store.setPurse(id, 5)
    const first = entityEdits(store.journal, store.items)
    expect(entityEdits(store.journal, store.items)).toBe(first)
    store.setLevel(id, 2)
    expect(entityEdits(store.journal, store.items)).toHaveLength(2)
  })

  it('ignores journal entries of other slots', () => {
    const entry: JournalEntry = {
      id: 'x',
      who: { role: 'dm' },
      cause: 'action',
      turn: 0,
      at: 1,
      changes: [{ target: 'notes', key: '1,1', old: null, new: 'a well' }],
    }
    expect(entityEdits([entry], [])).toEqual([])
  })
})

describe('playerEntityEdits', () => {
  const forPlayers = (store: Store) =>
    playerEntityEdits(store.journal, store.items, store.entities, store.turn)

  it('leaves out what the DM did before handing an entity over', () => {
    const store = setup()
    const id = store.addEntity('the lich', 'npc', 'dm')!.id
    store.renameEntity(id, 'guard')
    store.addItem(id, { name: 'phylactery', quantity: 1 })
    store.setEntityOwner(id, 'player')
    store.setPurse(id, 5)

    const rows = forPlayers(store).filter((one) => one.entityId === id)
    expect(rows.map((one) => one.field)).toEqual(['owner', 'hidden', 'purse'])
    expect(JSON.stringify(rows)).not.toContain('the lich')
    expect(JSON.stringify(rows)).not.toContain('phylactery')
  })

  it('sends copies, never the shared rows', () => {
    const store = setup()
    const id = store.entities[0].id
    store.setPurse(id, 5)
    expect(forPlayers(store)[0]).not.toBe(entityEdits(store.journal, store.items)[0])
    expect(forPlayers(store)[0]).toEqual(entityEdits(store.journal, store.items)[0])
  })
})

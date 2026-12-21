import { describe, expect, it } from 'vitest'
import { projectForPlayers, type PlayerProjection } from './projection'
import { decodeState, encodeState } from './snapshotCodec'
import { crawlStore } from './snapshotFixture'

/**
 * The fixture's spy, a hidden DM npc, and a hidden DM caravan holding poison,
 * edited by the DM while still the DM's, then handed to the players and edited
 * once more.
 */
const handedOver = () => {
  const store = crawlStore()
  const spy = store.entities.find((one) => one.kind === 'npc')!
  const wagons = store.addEntity('dm-secret-wagons', 'caravan', 'dm')!
  store.addItem(wagons.id, { name: 'poison' })
  const poison = store.items.find((one) => one.ownerId === wagons.id)!
  store.editItem(poison.id, { name: 'dm-secret-item', notes: 'dm-secret-note' })
  store.renameEntity(spy.id, 'dm-secret-name')
  store.setPurse(spy.id, 4321)
  for (const id of [spy.id, wagons.id]) {
    store.setEntityHidden(id, false)
    store.setEntityHostile(id, true)
    store.renameEntity(id, 'still the dm')
    store.setEntityOwner(id, 'player')
  }
  store.renameEntity(spy.id, 'turncoat')
  store.editItem(poison.id, { notes: 'now theirs' })
  return { store, spyId: spy.id, view: projectForPlayers(store.snapshot, store.field) }
}

describe('the hand edits, against a curious player', () => {
  it('sends no edit made while the entity was the DM, hidden or shown', () => {
    const { view } = handedOver()
    const text = JSON.stringify(view.entityEdits)
    // The item's name and notes and 'still the dm' were in the players' sight
    // when the edits after the hand-over were made, so those may carry them.
    for (const secret of ['dm-secret-name', 'dm-secret-wagons', '4321', '"hostile"']) {
      expect(text).not.toContain(secret)
    }
  })

  it('sends the hand-over and what came after it', () => {
    const { view, spyId } = handedOver()
    const rows = view.entityEdits.filter((one) => one.entityId === spyId)
    expect(rows.map((one) => one.field)).toEqual(expect.arrayContaining(['owner', 'name']))
    expect(rows.find((one) => one.field === 'name')?.new).toBe('turncoat')
  })

  it("sends nothing of a shown DM entity's edits", () => {
    const store = crawlStore()
    const spy = store.entities.find((one) => one.kind === 'npc')!
    store.setEntityHidden(spy.id, false)
    store.renameEntity(spy.id, 'dm-secret-name')
    store.setPurse(spy.id, 4321)
    const view = projectForPlayers(store.snapshot, store.field)
    expect(view.entities.some((one) => one.id === spy.id)).toBe(true)
    expect(view.entityEdits.some((one) => one.entityId === spy.id)).toBe(false)
  })

  it('names nobody: no seat, no player name, only a role', () => {
    const { view } = handedOver()
    for (const row of view.entityEdits) {
      expect(Object.keys(row).sort()).toEqual(
        expect.arrayContaining([
          'at',
          'by',
          'cause',
          'entityId',
          'field',
          'id',
          'kind',
          'new',
          'old',
          'turn',
        ]),
      )
      expect(['dm', 'player']).toContain(row.by)
      expect(Object.keys(row).every((key) => !['who', 'plays', 'seat'].includes(key))).toBe(true)
    }
  })
})

describe('edit rows on the wire, from a hostile host', () => {
  const view = (): PlayerProjection => handedOver().view

  const tampered = (change: (row: Record<string, unknown>) => void): string => {
    const wire = JSON.parse(encodeState(view())) as { entityEdits: Record<string, unknown>[] }
    change(wire.entityEdits[0])
    return JSON.stringify(wire)
  }

  it.each([
    ['an object for a value', (row: Record<string, unknown>) => (row.new = { a: 1 })],
    ['a list for a value', (row: Record<string, unknown>) => (row.old = [1])],
    ['an unknown editor', (row: Record<string, unknown>) => (row.by = 'seat-1')],
    ['an unknown kind', (row: Record<string, unknown>) => (row.kind = 'script')],
    ['an unknown cause', (row: Record<string, unknown>) => (row.cause = 'magic')],
    ['a negative turn', (row: Record<string, unknown>) => (row.turn = -1)],
    ['a time that is no number', (row: Record<string, unknown>) => (row.at = 'now')],
    ['an item that is no name', (row: Record<string, unknown>) => (row.item = 7)],
    ['no entity', (row: Record<string, unknown>) => delete row.entityId],
  ])('turns away a row with %s', (_, change) => {
    expect(decodeState(tampered(change))).toBeNull()
  })

  it('turns away edit rows that are not a list', () => {
    const wire = JSON.parse(encodeState(view())) as Record<string, unknown>
    wire.entityEdits = { 0: {} }
    expect(decodeState(JSON.stringify(wire))).toBeNull()
  })
})

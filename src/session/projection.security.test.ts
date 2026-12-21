import { describe, expect, it } from 'vitest'
import type { HexKey } from '../hex/coords'
import type { MapSnapshot } from '../persistence/mapState'
import { projectForPlayers } from './projection'
import { crawlStore } from './snapshotFixture'

/**
 * The fixture's spy, a DM npc, shown or hidden, revealed or not, standing at
 * `at` with a route through `route`. Hexes in `hiddenByHand` (by default its
 * own) are hidden by hand, so its sight from there gives the players nothing.
 */
const withSpy = (change: {
  hidden?: boolean
  revealRoute?: boolean
  at: HexKey
  route: HexKey[]
  hiddenByHand?: HexKey[]
}) => {
  const store = crawlStore()
  const map = store.snapshot
  const spy = map.entities.find((one) => one.kind === 'npc')!
  const waypoints = change.route.slice(-1)
  const next: MapSnapshot = {
    ...map,
    entities: map.entities.map((one) =>
      one.id === spy.id
        ? { ...one, hidden: change.hidden ?? false, revealRoute: change.revealRoute ?? true }
        : one,
    ),
    origins: map.origins.map((one) => (one.entityId === spy.id ? { ...one, hex: change.at } : one)),
    states: [
      ...map.states,
      {
        turn: 0,
        entityId: spy.id,
        at: change.at,
        carry: 0,
        pending: change.route,
        waypoints,
        riding: null,
      },
    ],
    queue: [
      ...map.queue,
      { entityId: spy.id, action: { kind: 'move', route: change.route, waypoints } },
    ],
    fogEdits: (change.hiddenByHand ?? [change.at]).map((hex) => ({ hex, revealed: false })),
  }
  const view = projectForPlayers(next, store.field)
  return {
    view,
    spyId: spy.id,
    state: view.states.find((one) => one.entityId === spy.id),
    order: view.queue.find((one) => one.entityId === spy.id),
  }
}

describe('a revealed npc route, against a curious player', () => {
  it('sends nothing of a hidden npc, revealed or not', () => {
    const { view, spyId } = withSpy({ hidden: true, at: '6,0', route: ['5,0', '4,0'] })
    expect(JSON.stringify(view)).not.toContain(`"${spyId}"`)
  })

  it('sends no route of an npc the DM has not revealed', () => {
    const { state, order } = withSpy({
      revealRoute: false,
      at: '3,0',
      route: ['4,0'],
      hiddenByHand: [],
    })
    expect(state?.pending).toEqual([])
    expect(state?.waypoints).toEqual([])
    expect(order).toBeUndefined()
  })

  it('never says which npcs the DM reveals', () => {
    const { view } = withSpy({ at: '3,0', route: ['4,0'], hiddenByHand: [] })
    expect(view.entities.every((one) => one.revealRoute === false)).toBe(true)
  })

  it('sends no hex of the route past the first one the players do not know', () => {
    const { state, order } = withSpy({
      at: '3,0',
      route: ['4,0', '-11,0', '2,0'],
      hiddenByHand: [],
    })
    const text = JSON.stringify([state, order])
    expect(text).not.toContain('-11,0')
    expect(text).not.toContain('"2,0"')
  })

  it('sends no hex of the route the DM hid by hand', () => {
    const { state, order } = withSpy({ at: '3,0', route: ['4,0', '5,0'], hiddenByHand: ['4,0'] })
    expect(state?.pending).toEqual([])
    expect(order?.action).toEqual({ kind: 'move', route: [], waypoints: [] })
  })

  it('keeps the hex of an npc standing on a hand-hidden hex', () => {
    const { state } = withSpy({ at: '3,0', route: ['4,0'] })
    expect(state?.at).toBeNull()
  })
})

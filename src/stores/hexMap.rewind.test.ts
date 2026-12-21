import { Color3 } from '@babylonjs/core/Maths/math.color'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it } from 'vitest'
import { hexKey, range, type Axial, type HexKey } from '../hex/coords'
import { parseMapFile, serialiseMap } from '../persistence/mapFile'
import { createJournalSync } from '../persistence/mapSession'
import { loadSnapshot, saveSnapshot } from '../persistence/mapState'
import { migrate } from '../persistence/schema'
import { openMemoryDatabase } from '../persistence/sqlite'
import { DM } from '../session/permissions'
import type { TerrainTile } from '../terrain/terrain'
import { useHexMapStore } from './hexMap'
import { toJson, type Json } from './journal'

const tile = (hex: Axial): TerrainTile => ({
  hex,
  terrain: 'grass',
  height: 1,
  level: 1,
  elevation: 1.5,
  color: new Color3(0, 0, 0),
})

type Store = ReturnType<typeof useHexMapStore>

const setup = (): Store => {
  const store = useHexMapStore()
  store.setTiles(new Map(range({ q: 0, r: 0 }, 6).map((hex) => [hexKey(hex), tile(hex)])))
  return store
}

const sorted = (values: Iterable<string>): string[] => [...values].sort()

/** Everything the journal follows, as plain JSON with the sets put in order. */
const game = (store: Store): Json =>
  toJson({
    entities: store.entities,
    merchants: store.merchants,
    items: store.items,
    resources: store.resources,
    catalogOverrides: store.catalogOverrides,
    origins: [...store.snapshot.origins].sort((a, b) => a.entityId.localeCompare(b.entityId)),
    queue: store.queue,
    notes: store.notes,
    events: store.events,
    locations: store.locations,
    supplies: store.supplies,
    abilities: store.abilities,
    characters: store.characters,
    terrainOverrides: store.terrainOverrides,
    roads: sorted(store.roads),
    rivers: sorted(store.rivers),
    fogEdits: { revealed: sorted(store.fogEdits.revealed), hidden: sorted(store.fogEdits.hidden) },
    revealed: store.revealed,
    playerReachCapped: store.playerReachCapped,
    resourceSpacing: store.resourceSpacing,
    turn: store.turn,
    worldRadius: store.worldRadius,
    resourceChances: store.resourceChances,
    terrain: store.terrain,
    encounterOverrides: store.encounterOverrides,
    seats: store.seats,
    frames: store.frames,
  })

const lastId = (store: Store): string => store.journal[store.journal.length - 1].id

beforeEach(() => {
  setActivePinia(createPinia())
})

describe('rewinding the map', () => {
  /** A note, a renamed party and a turn: three entries, and the state after each. */
  const threeSteps = (store: Store) => {
    const start = game(store)
    store.setNote('1,1', 'a well')
    const note = { id: lastId(store), state: game(store) }
    store.renameEntity(store.entities[0].id, 'heroes')
    const rename = { id: lastId(store), state: game(store) }
    store.advanceTurn()
    const turn = { id: lastId(store), state: game(store) }
    return { start, note, rename, turn }
  }

  it('puts the map back as it stood just after the entry', () => {
    const store = setup()
    const { note } = threeSteps(store)

    store.rewindTo(note.id)

    expect(game(store)).toEqual(note.state)
  })

  it('puts the map back to before the first entry for null', () => {
    const store = setup()
    const { start } = threeSteps(store)

    store.rewindTo(null)

    expect(game(store)).toEqual(start)
  })

  it('writes the rewind as an entry of its own and keeps every entry before it', () => {
    const store = setup()
    const { note } = threeSteps(store)
    const before = [...store.journal]

    store.rewindTo(note.id)

    expect(store.journal.slice(0, before.length)).toEqual(before)
    store.journal.slice(0, before.length).forEach((one, at) => expect(one).toBe(before[at]))
    expect(store.journal).toHaveLength(before.length + 1)
    expect(store.journal.at(-1)).toMatchObject({ cause: 'rewind', rewindTo: note.id })
  })

  it('names the very start as null', () => {
    const store = setup()
    threeSteps(store)
    store.rewindTo(null)
    expect(store.journal.at(-1)).toMatchObject({ cause: 'rewind', rewindTo: null })
  })

  it('is taken back by one undo', () => {
    const store = setup()
    const { rename, turn } = threeSteps(store)

    store.rewindTo(rename.id)
    expect(game(store)).toEqual(rename.state)
    store.undo()

    expect(game(store)).toEqual(turn.state)
    expect(store.journal.at(-1)?.cause).toBe('undo')
  })

  it('is taken back as well by rewinding to the entry just before it', () => {
    const store = setup()
    const { note, turn } = threeSteps(store)

    store.rewindTo(note.id)
    store.rewindTo(turn.id)

    expect(game(store)).toEqual(turn.state)
  })

  it('brings a world that was replaced back with its crawl, and undoes cleanly', () => {
    const store = setup()
    store.select({ q: 0, r: 0 })
    store.select({ q: 2, r: 0 })
    store.advanceTurn()
    store.setNote('1,1', 'a well')
    const kept = { id: lastId(store), state: game(store) }
    store.setTerrain({ seed: 99 })
    store.setWorldRadius(40)
    const now = game(store)

    store.rewindTo(kept.id)
    expect(game(store)).toEqual(kept.state)

    store.undo()
    expect(game(store)).toEqual(now)
    store.redo()
    expect(game(store)).toEqual(kept.state)
  })

  it('lets go of the hex and road end it pointed at when the world changes back', () => {
    const store = setup()
    store.setNote('1,1', 'a well')
    const note = lastId(store)
    store.setTerrain({ seed: 99 })
    store.selectHex({ q: 1, r: 1 })
    store.setDmTool('road')
    store.click({ q: 0, r: 0 })
    expect(store.roadTail).not.toBeNull()

    store.rewindTo(note)

    expect(store.terrain.seed).not.toBe(99)
    expect(store.notes.get('1,1')).toBe('a well')
    expect(store.selectedHex).toBeNull()
    expect(store.roadTail).toBeNull()
  })

  it('keeps a guest seated after the point, with the entities they play', () => {
    const store = setup()
    const caravan = store.addEntity('the caravan', 'caravan')!
    const tobin = store.addEntity('the scouts', 'party')!
    store.setNote('1,1', 'a well')
    const note = lastId(store)
    store.assignEntity(tobin.id, 'Tobin')
    store.assignEntity(caravan.id, 'Tobin')
    store.setNote('2,2', 'a cave')
    const seats = store.seats
    const owned = store.entities.map(({ id, owner, hidden, hostile }) => ({
      id,
      owner,
      hidden,
      hostile,
    }))
    expect(store.seatsFor('Tobin')).toEqual(expect.arrayContaining([tobin.id, caravan.id]))

    store.rewindTo(note)

    expect(store.notes.has('2,2')).toBe(false)
    expect(store.seats).toBe(seats)
    expect(store.seatsFor('Tobin')).toEqual(expect.arrayContaining([tobin.id, caravan.id]))
    expect(store.entities.find((one) => one.id === caravan.id)?.owner).toBe('player')
    expect(store.entities.some((one) => one.id === tobin.id)).toBe(true)

    store.undo()
    expect(store.seats).toBe(seats)
    expect(
      store.entities.map(({ id, owner, hidden, hostile }) => ({ id, owner, hidden, hostile })),
    ).toEqual(owned)
  })

  it('does nothing for the newest entry, an unknown one, or an empty journal', () => {
    const store = setup()
    store.rewindTo(null)
    expect(store.journal).toEqual([])

    threeSteps(store)
    const length = store.journal.length
    store.rewindTo(lastId(store))
    store.rewindTo('no such entry')

    expect(store.journal).toHaveLength(length)
    expect(store.canUndo).toBe(false)
  })

  it('does nothing while a brush stroke is open', () => {
    const store = setup()
    const { note } = threeSteps(store)
    store.setDmTool('paint')
    store.startStroke({ q: 2, r: 2 })
    const during = game(store)

    store.rewindTo(note.id)
    expect(game(store)).toEqual(during)

    store.endStroke()
  })

  it('leaves the view alone, and lets go of an entity that is gone', () => {
    const store = setup()
    store.setNote('1,1', 'a well')
    const note = lastId(store)
    const scouts = store.addEntity('scouts')!
    store.selectEntity(scouts.id)
    store.selectHex({ q: 1, r: 1 })
    store.setDmTool('fog')

    store.rewindTo(note)

    expect(store.entities.some((one) => one.id === scouts.id)).toBe(false)
    expect(store.selectedId).toBe('')
    expect(store.selectedHex).toBe('1,1')
    expect(store.dmTool).toBe('fog')
  })

  it('is refused to a player', () => {
    const store = setup()
    const { note } = threeSteps(store)
    const before = game(store)
    const length = store.journal.length
    store.dmView = false

    store.rewindTo(note.id)

    expect(game(store)).toEqual(before)
    expect(store.journal).toHaveLength(length)
    store.dmView = true
    store.rewindTo(note.id)
    expect(game(store)).not.toEqual(before)
  })

  it('travels with the map through a file', () => {
    const store = setup()
    const { note } = threeSteps(store)
    store.rewindTo(note.id)

    const opened = parseMapFile(serialiseMap(store.snapshot))

    expect(opened.ok && opened.snapshot.journal.at(-1)).toMatchObject({
      cause: 'rewind',
      rewindTo: note.id,
    })
  })

  it('reaches the saved database through the journal tail, undo included', async () => {
    const store = setup()
    const { note } = threeSteps(store)
    const db = await openMemoryDatabase()
    migrate(db)
    const sync = createJournalSync()
    const save = (): void => {
      const tail = sync.tail(store.journal)
      saveSnapshot(db, store.snapshot, tail)
      sync.confirm(tail)
    }
    save()

    store.rewindTo(note.id)
    save()
    expect(loadSnapshot(db)!.journal).toEqual(store.journal)

    store.undo()
    store.rewindTo(null)
    save()
    expect(loadSnapshot(db)!.journal).toEqual(store.journal)
    expect(store.journal.map((one) => one.cause).slice(-3)).toEqual(['rewind', 'undo', 'rewind'])
  })

  // Measured at 3-6 ms. The best of three runs, held to the 50 ms budget, so a
  // loaded machine does not fail it while a cost that grows with the square
  // of the journal still does.
  it('goes back over five thousand entries, a world change among them, in under 50 ms', () => {
    const store = setup()
    const start = game(store)
    const party = store.entities[0].id
    for (let at = 0; at < 5000; at += 1) {
      if (at === 2500) store.setTerrain({ seed: 4321 })
      else if (at % 2 === 0) store.setNote(`${at % 97},${at % 89}`, `note ${at}`)
      else store.actAs(DM, () => store.renameEntity(party, `party ${at}`))
    }
    expect(store.journal.length).toBeGreaterThanOrEqual(4900)

    let best = Infinity
    for (let run = 0; run < 3; run += 1) {
      const began = performance.now()
      store.rewindTo(null)
      best = Math.min(best, performance.now() - began)
      expect(game(store)).toEqual(start)
      store.undo()
    }

    expect(best).toBeLessThan(50)
  })
})

/** A small seeded random source, so a failing sequence can be run again. */
const randomFrom = (seed: number) => {
  let state = seed >>> 0
  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const int = (below: number): number => Math.floor(next() * below)
  const pick = <T>(list: readonly T[]): T | undefined => list[int(list.length)]
  return { int, pick }
}

interface Owned {
  id: string
  owner: string
  hidden: boolean
  hostile: boolean
}

/**
 * The state at an earlier point as a rewind brings it back: the seating as it
 * is now, each entity's owner as it is now (with hidden and hostile when the
 * owner changed).
 */
const seatedAsNow = (earlier: Json, now: Json): Json => {
  const was = earlier as Record<string, Json>
  const is = now as Record<string, Json>
  const current = is.entities as unknown as Owned[]
  const byId = new Map(current.map((one) => [one.id, one]))
  const kept = (was.entities as unknown as Owned[]).map((one) => {
    const today = byId.get(one.id)
    if (!today || today.owner === one.owner) return one
    return { ...one, owner: today.owner, hidden: today.hidden, hostile: today.hostile }
  })
  return { ...was, entities: kept as unknown as Json, seats: is.seats }
}

describe('rewinding after any run of actions', () => {
  const play = (store: Store, seed: number, steps: number) => {
    const random = randomFrom(seed)
    const hex = (): Axial => ({ q: random.int(7) - 3, r: random.int(7) - 3 })
    const key = (): HexKey => hexKey(hex())
    const anyone = (): string | undefined => random.pick(store.entities)?.id
    const caravan = (): string | undefined =>
      store.entities.find((one) => one.kind === 'caravan')?.id

    const actions: (() => unknown)[] = [
      () => store.addEntity(`e${random.int(100)}`, random.pick(['party', 'caravan', 'npc'])),
      () => {
        const id = anyone()
        if (id) store.renameEntity(id, `n${random.int(100)}`)
      },
      () => {
        const id = anyone()
        if (id && store.entities.length > 1) store.removeEntity(id)
      },
      () => {
        const id = anyone()
        if (!id) return
        store.selectEntity(id)
        store.select(hex())
      },
      () => store.advanceTurn(),
      () => store.rewindTurn(),
      () => store.goToTurn(random.int(4)),
      () => store.setNote(key(), random.int(3) === 0 ? '' : `note ${random.int(9)}`),
      () => store.addEvent(key(), { title: `ev${random.int(9)}`, description: '' }),
      () => {
        const [at, list] = random.pick([...store.events]) ?? []
        const one = list && random.pick(list)
        if (at && one) store.removeEvent(at, one.id)
      },
      () => store.addLocation(key(), { name: 'Oakvale', kind: 'village', description: '' }),
      () => {
        const id = anyone()
        if (id) store.addItem(id, { name: `item${random.int(9)}`, quantity: 1 + random.int(3) })
      },
      () => {
        const item = random.pick(store.items)
        if (item) store.editItem(item.id, { weight: random.int(2) === 0 ? null : random.int(9) })
      },
      () => {
        const item = random.pick(store.items)
        if (item) store.removeItem(item.id)
      },
      () => {
        const item = random.pick(store.items)
        const to = anyone()
        if (item && to) store.transferItem(item.id, to, 1)
      },
      () => {
        const id = caravan()
        if (id) store.addMerchant(id, 'smith', `m${random.int(9)}`, 1 + random.int(5))
      },
      () => {
        const id = caravan()
        if (id) store.setSupply(id, 'food', random.int(50))
      },
      () => {
        const id = anyone()
        if (id) store.setAbility(id, 'strength', 3 + random.int(15))
      },
      () => {
        const id = anyone()
        if (id) store.setPurse(id, random.int(500))
      },
      () => store.editCatalogEntry('smith.sharpen', { price: `${random.int(9)} gp` }),
      () => store.addResource(key(), 'timber'),
      () => {
        const one = random.pick(store.resources)
        if (one) store.removeResource(one.id)
      },
      () => store.setResourceChance('grass', random.int(10) / 10),
      () => store.setResourceSpacing(1 + random.int(4)),
      () => store.setRevealed(random.int(2) === 0),
      () => store.setPlayerReachCapped(random.int(2) === 0),
      () => store.removeEncounter(store.encounterTable('grass', 'day')[0].id),
      () => store.setEncounter(store.encounterTable('grass', 'day')[0].id, { weight: 9 }),
      () => store.seatPlayer(`P${random.int(4)}`),
      () => {
        const id = anyone()
        if (id) store.assignEntity(id, random.int(2) === 0 ? null : `P${random.int(4)}`)
      },
      () => {
        const tool = random.pick(['paint', 'fog'] as const)!
        store.setDmTool(tool)
        if (tool === 'fog') store.setFogMode(random.int(2) === 0 ? 'reveal' : 'hide')
        store.startStroke(hex())
        store.continueStroke(hex())
        store.endStroke()
        store.setDmTool('select')
      },
      () => {
        store.setDmTool(random.pick(['road', 'river'] as const)!)
        store.click(hex())
        store.click(hex())
        store.finishRoad()
        store.setDmTool('select')
      },
      () => store.undo(),
      () => store.redo(),
      () => store.setTerrain({ seed: random.int(1000) }),
      () => store.setWorldRadius(40 + random.int(3) * 10),
      () => store.clearHistory(),
      () => {
        const target = random.pick([null, ...store.journal.map((one) => one.id)])
        if (target !== undefined) store.rewindTo(target)
      },
    ]

    const after = new Map<string | null, Json>([[null, game(store)]])
    for (let step = 0; step < steps; step += 1) {
      random.pick(actions)!()
      if (store.journal.length > 0) after.set(lastId(store), game(store))
    }
    return after
  }

  it.each([1, 2, 3, 4, 5, 6])(
    'seed %i: each point comes back exactly, and undo returns',
    (seed) => {
      const store = setup()
      const after = play(store, seed, 120)
      const ids = new Set(store.journal.map((one) => one.id))
      const now = game(store)
      const random = randomFrom(seed * 31)

      const points = [...after.keys()].filter((id) => id === null || ids.has(id))
      for (const target of points) {
        const newest = lastId(store)
        if (target === newest) continue
        store.rewindTo(target)
        expect(game(store)).toEqual(seatedAsNow(after.get(target)!, now))

        // Now and then the rewind stays, and the next one starts from it. A
        // rewind to where the map already stood writes no entry.
        if (random.int(4) === 0) {
          store.rewindTo(newest)
          expect(game(store)).toEqual(now)
        } else {
          store.undo()
          expect(game(store)).toEqual(now)
        }
      }
    },
  )
})

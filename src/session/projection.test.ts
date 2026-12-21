import { Color3 } from '@babylonjs/core/Maths/math.color'
import { createPinia, setActivePinia } from 'pinia'
import { describe, expect, it } from 'vitest'
import type { Entity } from '../entities/entity'
import { hexKey, range, type Axial, type HexKey } from '../hex/coords'
import type { MapSnapshot } from '../persistence/mapState'
import { useHexMapStore } from '../stores/hexMap'
import { fieldFromTiles } from '../terrain/field'
import { defaultResourceChances } from '../terrain/resources'
import type { TerrainTile } from '../terrain/terrain'
import { createProjector, projectForPlayers, type PlayerProjection } from './projection'

const tile = (hex: Axial): TerrainTile => ({
  hex,
  terrain: 'grass',
  height: 1,
  level: 1,
  elevation: 1.5,
  color: new Color3(0, 0, 0),
})

const flatTiles = (radius: number): Map<HexKey, TerrainTile> =>
  new Map(range({ q: 0, r: 0 }, radius).map((hex) => [hexKey(hex), tile(hex)]))

const field = fieldFromTiles(flatTiles(9))

const entity = (id: string, kind: Entity['kind'], hidden: boolean): Entity => ({
  id,
  name: id,
  kind,
  owner: hidden ? 'dm' : 'player',
  color: '#ffffff',
  pacePerTurn: 1,
  sight: 2,
  darkvision: false,
  hidden,
  hostile: false,
})

const still = { carry: 0, pending: [], waypoints: [], riding: null }

const SECRET = '0123456789abcdef0123456789abcdef'

/**
 * A party walking from 0,0 to 1,0 to its caravan waiting there, and a hidden npc
 * and a hidden caravan far off to the west and east where nobody has looked.
 * A rider sits in the hidden caravan.
 */
const snapshot = (): MapSnapshot => ({
  tableId: 'a1b2c3d4e5f60718293a4b5c6d7e8f90',
  terrain: { seed: 1234, scale: 1, seaLevel: 0, relief: 1, style: 'classic' },
  worldRadius: 9,
  fog: true,
  revealed: false,
  fogSeeThrough: false,
  playerReachCapped: false,
  showSight: true,
  showHistory: true,
  turn: 1,
  selectedId: 'spy',
  entities: [
    entity('party', 'party', false),
    { ...entity('caravan', 'caravan', false), portrait: 'night-camp' },
    entity('spy', 'npc', true),
    entity('smugglers', 'caravan', true),
    entity('stowaway', 'party', false),
  ],
  origins: [
    { entityId: 'party', turn: 0, hex: '0,0' },
    { entityId: 'caravan', turn: 0, hex: '1,0' },
    { entityId: 'spy', turn: 0, hex: '-7,0' },
    { entityId: 'smugglers', turn: 0, hex: '7,0' },
    { entityId: 'stowaway', turn: 0, hex: '7,0' },
  ],
  record: [
    {
      turn: 0,
      entityId: 'party',
      kind: 'move',
      from: '0,0',
      to: '1,0',
      entered: ['1,0'],
      spent: 1,
      carry: 0,
    },
    {
      turn: 0,
      entityId: 'caravan',
      kind: 'wait',
      from: '1,0',
      to: '1,0',
      entered: [],
      spent: 0,
      carry: 0,
    },
    {
      turn: 0,
      entityId: 'spy',
      kind: 'move',
      from: '-7,0',
      to: '-7,1',
      entered: ['-7,1'],
      spent: 1,
      carry: 0,
    },
    {
      turn: 0,
      entityId: 'smugglers',
      kind: 'wait',
      from: '7,0',
      to: '7,0',
      entered: [],
      spent: 0,
      carry: 0,
    },
    {
      turn: 0,
      entityId: 'stowaway',
      kind: 'wait',
      from: '7,0',
      to: '7,0',
      entered: [],
      spent: 0,
      carry: 0,
    },
    // A turn the crawl was wound back from.
    {
      turn: 1,
      entityId: 'party',
      kind: 'move',
      from: '1,0',
      to: '2,0',
      entered: ['2,0'],
      spent: 1,
      carry: 0,
    },
  ],
  states: [
    { turn: 0, entityId: 'party', ...still, at: '1,0' },
    { turn: 0, entityId: 'caravan', ...still, at: '1,0' },
    { turn: 0, entityId: 'spy', ...still, at: '-7,1', pending: ['-7,2'], waypoints: ['-7,2'] },
    { turn: 0, entityId: 'smugglers', ...still, at: '7,0' },
    { turn: 0, entityId: 'stowaway', ...still, at: '7,0', riding: 'smugglers' },
    { turn: 1, entityId: 'party', ...still, at: '2,0' },
  ],
  queue: [
    { entityId: 'party', action: { kind: 'move', route: ['2,0'], waypoints: ['2,0'] } },
    { entityId: 'spy', action: { kind: 'move', route: ['-7,2'], waypoints: ['-7,2'] } },
  ],
  supplies: [
    { entityId: 'caravan', turn: 0, food: 10, gold: 20 },
    { entityId: 'smugglers', turn: 0, food: 77, gold: 999 },
  ],
  abilities: [
    {
      entityId: 'party',
      strength: 16,
      dexterity: 12,
      constitution: 14,
      intelligence: 8,
      wisdom: 10,
      charisma: 3,
    },
    {
      entityId: 'spy',
      strength: 9,
      dexterity: 18,
      constitution: 11,
      intelligence: 15,
      wisdom: 13,
      charisma: 17,
    },
  ],
  notes: [{ hex: '0,0', text: 'the innkeeper is the spy' }],
  events: [
    { hex: '0,0', id: 'written', title: 'a signpost', description: 'points north' },
    { hex: '1,0', id: 'met', title: 'wolves', description: 'a pack', turn: 1 },
    { hex: '1,0', id: 'unmet', title: 'bandits', description: 'not yet', turn: 3 },
    { hex: '-7,0', id: 'far-event', title: 'a lair', description: 'deep' },
  ],
  locations: [
    { hex: '1,1', id: 'near-place', name: 'a mill', kind: 'village', description: 'busy' },
    { hex: '-7,0', id: 'far-place', name: 'a keep', kind: 'castle', description: 'secret' },
  ],
  merchants: [
    { id: 'm-shown', caravanId: 'caravan', name: 'Ada', type: 'smith', level: 2 },
    { id: 'm-hidden', caravanId: 'smugglers', name: 'Bram', type: 'smith', level: 9 },
  ],
  items: [
    { id: 'i-party', ownerId: 'party', name: 'rope', quantity: 1, notes: '', weight: null },
    { id: 'i-caravan', ownerId: 'caravan', name: 'salt', quantity: 5, notes: '', weight: 1 },
    {
      id: 'i-smugglers',
      ownerId: 'smugglers',
      name: 'contraband',
      quantity: 3,
      notes: '',
      weight: 2,
    },
    { id: 'i-spy', ownerId: 'spy', name: 'poison', quantity: 1, notes: '', weight: null },
  ],
  catalogOverrides: [],
  resources: [
    { id: 'r-near', hex: '1,1', type: 'herbs', origin: 'generated' },
    { id: 'r-far', hex: '-7,0', type: 'herbs', origin: 'manual' },
    { id: 'r-fogged', hex: '0,1', type: 'herbs', origin: 'generated' },
  ],
  resourceChances: defaultResourceChances(),
  resourceSpacing: 3,
  fogEdits: [
    { hex: '-9,0', revealed: true },
    { hex: '0,1', revealed: false },
  ],
  encounterOverrides: [
    {
      kind: 'add',
      entry: {
        id: 'secret-encounter',
        terrain: 'grass',
        when: 'day',
        weight: 1,
        title: 'the dragon wakes',
        description: 'dm only',
      },
    },
  ],
  roads: [
    { a: '0,0', b: '1,0' },
    { a: '-7,0', b: '-6,0' },
  ],
  rivers: [
    { a: '1,0', b: '1,1' },
    { a: '-7,1', b: '-6,1' },
  ],
  terrainOverrides: [{ hex: '-8,0', terrain: 'peaks' }],
  seats: [{ name: 'Mira', entityId: 'party' }],
  seatSecrets: [{ name: 'Mira', secret: SECRET }],
  characters: [
    { entityId: 'spy', purse: 777, level: 11 },
    { entityId: 'party', purse: 12, level: 3 },
  ],
  journal: [
    {
      id: 'journal-1',
      who: { role: 'dm' },
      cause: 'action',
      turn: 0,
      at: 1700000000000,
      changes: [{ target: 'notes', key: '0,0', old: null, new: 'a secret door' }],
    },
  ],
})

const project = (map: MapSnapshot = snapshot()): PlayerProjection => projectForPlayers(map, field)

const HIDDEN_IDS = ['spy', 'smugglers', 'm-hidden', 'i-smugglers', 'i-spy']

describe('what the players never get', () => {
  it('leaves hidden entities out, and their ids appear nowhere', () => {
    const view = project()
    expect(view.entities.map((one) => one.id)).toEqual(['party', 'caravan', 'stowaway'])

    const text = JSON.stringify(view)
    for (const id of HIDDEN_IDS) expect(text).not.toContain(`"${id}"`)
  })

  it("leaves out hidden entities' states, routes and queued orders", () => {
    const view = project()
    expect(view.states.map((one) => one.entityId)).toEqual(['party', 'caravan', 'stowaway'])
    expect(view.origins.map((one) => one.entityId)).toEqual(['party', 'caravan', 'stowaway'])
    expect(view.queue.map((one) => one.entityId)).toEqual(['party'])
    expect(JSON.stringify(view)).not.toContain('-7,2')
  })

  it("leaves out hidden entities' journey rows", () => {
    const view = project()
    expect(view.record.every((row) => row.entityId !== 'spy' && row.entityId !== 'smugglers')).toBe(
      true,
    )
  })

  it('leaves out turns the crawl was wound back from', () => {
    expect(project().record.every((row) => row.turn < 1)).toBe(true)
  })

  it('leaves out inventories, merchants and supplies of hidden entities', () => {
    const view = project()
    expect(view.items.map((one) => one.id)).toEqual(['i-party', 'i-caravan'])
    expect(view.merchants.map((one) => one.id)).toEqual(['m-shown'])
    expect(view.supplies).toEqual([{ entityId: 'caravan', food: 10, gold: 20 }])
    expect(JSON.stringify(view.characters)).not.toContain('777')
  })

  it("gives every visible party and npc its scores, and none of a hidden one's", () => {
    expect(project().abilities).toEqual([
      {
        entityId: 'party',
        strength: 16,
        dexterity: 12,
        constitution: 14,
        intelligence: 8,
        wisdom: 10,
        charisma: 3,
      },
      {
        entityId: 'stowaway',
        strength: 10,
        dexterity: 10,
        constitution: 10,
        intelligence: 10,
        wisdom: 10,
        charisma: 10,
      },
    ])
  })

  it('sends no row at all for a hidden caravan, even one with orders', () => {
    const map = snapshot()
    const view = project({
      ...map,
      queue: [
        ...map.queue,
        { entityId: 'smugglers', action: { kind: 'move', route: ['8,0'], waypoints: [] } },
      ],
    })
    const rows = (list: readonly object[]): string[] =>
      list.map((one) => JSON.stringify(one)).filter((text) => text.includes('"smugglers"'))
    expect(rows(view.entities)).toEqual([])
    expect(rows(view.states)).toEqual([])
    expect(rows(view.queue)).toEqual([])
    expect(rows(view.supplies)).toEqual([])
    expect(rows(view.merchants)).toEqual([])
    expect(rows(view.items)).toEqual([])
  })

  it("sends a caravan's supplies as they stand this turn, not as set for a later one", () => {
    const map = snapshot()
    const later = { entityId: 'caravan', turn: 3, food: 99, gold: 99 }
    expect(project({ ...map, supplies: [...map.supplies, later] }).supplies).toEqual([
      { entityId: 'caravan', food: 10, gold: 20 },
    ])
  })

  it('does not name a hidden carrier its riders are in', () => {
    const stowaway = project().states.find((one) => one.entityId === 'stowaway')
    expect(stowaway).toMatchObject({ at: '7,0', riding: null })
  })

  it('keeps ground only a hidden entity saw out of the explored set', () => {
    const view = project()
    expect(view.explored).not.toContain('-7,0')
    expect(view.explored).not.toContain('-7,1')
    expect(view.visible).not.toContain('-7,1')
  })

  it('leaves out DM notes and encounter tables', () => {
    const text = JSON.stringify(project())
    expect(text).not.toContain('innkeeper')
    expect(text).not.toContain('dragon')
    expect(project()).not.toHaveProperty('notes')
    expect(project()).not.toHaveProperty('encounterOverrides')
  })

  it('sends no seed or generation controls, and terrain only for explored hexes', () => {
    const view = project()
    expect(view).not.toHaveProperty('terrain')
    expect(view).not.toHaveProperty('terrainOverrides')
    expect(view).not.toHaveProperty('resourceChances')
    expect(view).not.toHaveProperty('resourceSpacing')
    expect(JSON.stringify(view)).not.toContain('1234')
    expect(view.tiles.map((one) => one.hex)).toEqual(view.explored)
    expect(view.tiles.some((one) => one.hex === '-8,0')).toBe(false)
  })

  it('sends the result of the fog edits, not the edits', () => {
    const view = project()
    expect(view).not.toHaveProperty('fogEdits')
    expect(view.explored).toContain('-9,0')
    expect(view.explored).not.toContain('0,1')
    expect(view.visible).not.toContain('0,1')
  })

  it('leaves out resources off explored ground, and their origin everywhere', () => {
    expect(project().resources).toEqual([{ id: 'r-near', hex: '1,1', type: 'herbs' }])
  })

  it('leaves out locations and events off explored ground', () => {
    const view = project()
    expect(view.locations.map((one) => one.id)).toEqual(['near-place'])
    expect(view.events.map((one) => one.id)).not.toContain('far-event')
  })

  it('leaves out encounters met after this turn', () => {
    expect(project().events.map((one) => one.id)).toEqual(['written', 'met'])
  })

  it('leaves out roads and rivers off explored ground', () => {
    const view = project()
    expect(view.roads).toEqual([{ a: '0,0', b: '1,0' }])
    expect(view.rivers).toEqual([{ a: '1,0', b: '1,1' }])
  })

  it("leaves out the DM's view state", () => {
    const view = project()
    for (const key of [
      'dmView',
      'selectedId',
      'showSight',
      'showHistory',
      'fog',
      'fogSeeThrough',
      'seats',
      'seatSecrets',
      'tableId',
    ]) {
      expect(view).not.toHaveProperty(key)
    }
  })

  it('leaves out who is seated at which token', () => {
    expect(JSON.stringify(project())).not.toContain('Mira')
  })

  // A joined player's token carries their name, so names are no secret; the
  // seat secret that lets a name back in must be.
  it('leaves out the seat secrets, even for a token named after its player', () => {
    const map = snapshot()
    const named: MapSnapshot = {
      ...map,
      entities: map.entities.map((one) => (one.id === 'party' ? { ...one, name: 'Mira' } : one)),
    }
    const text = JSON.stringify(project(named))
    expect(text).toContain('Mira')
    expect(text).not.toContain(SECRET)
    expect(text).not.toContain('secret')
    expect(text).not.toContain('seat')
    expect(text).not.toContain(map.tableId)
  })

  it('leaves out the change journal', () => {
    const view = project()
    expect(view).not.toHaveProperty('journal')
    const text = JSON.stringify(view)
    expect(text).not.toContain('journal-1')
    expect(text).not.toContain('a secret door')
  })
})

describe('the hand edits to an entity', () => {
  const edit = (target: string, key: string, field: string, old: string, next: string) => ({
    id: `edit-${key}-${field}`,
    who: { role: 'dm' as const },
    cause: 'action' as const,
    turn: 0,
    at: 1700000000000,
    changes: [{ target, key, field, old, new: next }],
  })

  const edited = (): MapSnapshot => {
    const map = snapshot()
    return {
      ...map,
      entities: [...map.entities, { ...entity('guard', 'npc', false), owner: 'dm' }],
      journal: [
        edit('entities', 'party', 'name', 'party', 'heroes'),
        edit('entities', 'spy', 'name', 'spy', 'rogue'),
        edit('entities', 'guard', 'name', 'guard', 'captain'),
        {
          ...edit('characters', 'party', 'x', '', ''),
          changes: [
            {
              target: 'characters',
              key: 'party',
              old: null,
              new: { purse: 12, level: 3 },
            },
          ],
        },
        edit('notes', '0,0', 'x', 'a', 'b'),
      ],
    }
  }

  it("sends a player-owned shown entity's edits", () => {
    expect(project(edited()).entityEdits.map((one) => [one.entityId, one.field])).toEqual([
      ['party', 'name'],
      ['party', 'purse'],
      ['party', 'level'],
    ])
  })

  it("sends nothing of a DM-owned entity's, shown or hidden", () => {
    const text = JSON.stringify(project(edited()).entityEdits)
    expect(text).not.toContain('captain')
    expect(text).not.toContain('rogue')
  })

  it("sends nothing of a hidden player-owned entity's, and leaves its id out", () => {
    const map = edited()
    const view = project({
      ...map,
      entities: map.entities.map((one) => (one.id === 'spy' ? { ...one, owner: 'player' } : one)),
    })
    expect(view.entityEdits.some((one) => one.entityId === 'spy')).toBe(false)
    expect(JSON.stringify(view)).not.toContain('rogue')
  })

  it('names who edited by role alone', () => {
    const map = edited()
    const view = project({
      ...map,
      journal: [{ ...map.journal[0], who: { role: 'player', plays: ['party', 'spy'] } }],
    })
    expect(view.entityEdits).toEqual([expect.objectContaining({ by: 'player' })])
    expect(JSON.stringify(view)).not.toContain('plays')
  })

  it('is empty for a map with an empty journal', () => {
    expect(project({ ...snapshot(), journal: [] }).entityEdits).toEqual([])
  })

  const entry = (
    n: number,
    field: string,
    old: string | boolean,
    next: string | boolean,
    turn = 0,
  ) => ({
    id: `entry-${n}`,
    who: { role: 'dm' as const },
    cause: 'action' as const,
    turn,
    at: 1700000000000 + n,
    changes: [{ target: 'entities', key: 'guard', field, old, new: next }],
  })

  const withGuard = (owner: Entity['owner'], hidden: boolean, journal: MapSnapshot['journal']) => {
    const map = snapshot()
    return project({
      ...map,
      entities: [...map.entities, { ...entity('guard', 'npc', hidden), owner }],
      journal,
    }).entityEdits
  }

  const fields = (edits: readonly { field: string }[]) => edits.map((one) => one.field)

  it('DM-owned, edited, then assigned: the edits before the assignment are not sent', () => {
    const edits = withGuard('player', false, [
      entry(1, 'name', 'the lich', 'guard'),
      entry(2, 'hidden', true, false),
      entry(3, 'owner', 'dm', 'player'),
      entry(4, 'name', 'guard', 'captain'),
    ])
    expect(fields(edits)).toEqual(['owner', 'name'])
    expect(JSON.stringify(edits)).not.toContain('the lich')
  })

  it('hidden, edited, then shown: only the showing and what came after are sent', () => {
    const edits = withGuard('player', false, [
      entry(1, 'name', 'traitor', 'guard'),
      entry(2, 'hidden', false, true),
      entry(3, 'name', 'guard', 'turncoat'),
      entry(4, 'hidden', true, false),
      entry(5, 'name', 'turncoat', 'captain'),
    ])
    expect(edits.map((one) => [one.id, one.field, one.new])).toEqual([
      ['entry-1:0:0', 'name', 'guard'],
      ['entry-4:0:0', 'hidden', false],
      ['entry-5:0:0', 'name', 'captain'],
    ])
  })

  it('owned, back to the DM, then owned again: the DM spell is left out', () => {
    const edits = withGuard('player', false, [
      entry(1, 'name', 'guard', 'warden'),
      entry(2, 'owner', 'player', 'dm'),
      entry(3, 'name', 'warden', 'the lich'),
      entry(4, 'owner', 'dm', 'player'),
    ])
    expect(edits.map((one) => [one.field, one.new])).toEqual([
      ['name', 'warden'],
      ['owner', 'player'],
    ])
    expect(JSON.stringify(edits)).not.toContain('the lich')
  })

  it('owned, then back to the DM: nothing is sent', () => {
    const edits = withGuard('dm', false, [
      entry(1, 'name', 'guard', 'warden'),
      entry(2, 'owner', 'player', 'dm'),
    ])
    expect(edits).toEqual([])
  })

  it('leaves out edits from past the turn, as after a rewind', () => {
    const edits = withGuard('player', false, [
      entry(1, 'name', 'guard', 'warden', 1),
      entry(2, 'name', 'warden', 'the lich', 2),
    ])
    expect(edits.map((one) => one.new)).toEqual(['warden'])
  })

  it('leaves out edits made before the entity was placed', () => {
    const placed = {
      ...entry(2, 'x', '', ''),
      changes: [
        {
          target: 'entities',
          key: 'guard',
          old: null,
          new: { id: 'guard', name: 'guard', owner: 'player', hidden: false },
        },
      ],
    }
    const edits = withGuard('player', false, [
      entry(1, 'name', 'the lich', 'guard'),
      placed,
      entry(3, 'name', 'guard', 'warden'),
    ])
    expect(edits.map((one) => one.new)).toEqual(['warden'])
  })
})

describe('what the players do get', () => {
  it('has the clock and the world size', () => {
    const view = project()
    expect(view.turn).toBe(1)
    expect(view.clock.turn).toBe(1)
    expect(view.worldRadius).toBe(9)
  })

  it("has the DM's word on whether their orders stop at one turn", () => {
    expect(project().playerReachCapped).toBe(false)
    expect(project({ ...snapshot(), playerReachCapped: true }).playerReachCapped).toBe(true)
  })

  it('has every visible entity where it stands now, with its orders', () => {
    const view = project()
    expect(view.states.find((one) => one.entityId === 'party')).toMatchObject({ at: '1,0' })
    expect(view.queue).toEqual([
      { entityId: 'party', action: { kind: 'move', route: ['2,0'], waypoints: ['2,0'] } },
    ])
    expect(view.record.map((row) => row.entityId)).toEqual(['party', 'caravan', 'stowaway'])
  })

  it("has a visible caravan's portrait", () => {
    const view = project()
    expect(view.entities.find((one) => one.id === 'caravan')?.portrait).toBe('night-camp')
  })

  it('shows the players which visible entities are hostile, the hidden ones still left out', () => {
    const map = snapshot()
    map.entities = map.entities.map((one) =>
      one.id === 'caravan' || one.id === 'spy' ? { ...one, hostile: true } : one,
    )
    const view = project(map)
    expect(view.entities.map((one) => [one.id, one.hostile])).toEqual([
      ['party', false],
      ['caravan', true],
      ['stowaway', false],
    ])
  })

  it('has the purse and level of every visible party and npc, untouched ones at the defaults', () => {
    expect(project().characters).toEqual([
      { entityId: 'party', purse: 12, level: 3 },
      { entityId: 'stowaway', purse: 0, level: 1 },
    ])
  })

  it('has what the visible entities saw on every turn so far, and what is in sight now', () => {
    const view = project()
    for (const hex of ['-2,0', '0,0', '1,0', '3,0', '7,0']) expect(view.explored).toContain(hex)
    expect(view.visible).toContain('3,0')
    expect(view.visible).not.toContain('-2,0')
    expect(view.visible.every((hex) => view.explored.includes(hex))).toBe(true)
  })

  it('has the whole world, roads and all, once the DM reveals the map', () => {
    const view = project({ ...snapshot(), revealed: true })
    expect(view.explored).toHaveLength(3 * 9 * 10 + 1)
    expect(view.tiles).toHaveLength(view.explored.length)
    expect(view.roads.length).toBeGreaterThanOrEqual(project().roads.length)
  })

  it('has the ground of every explored hex', () => {
    const view = project()
    expect(view.tiles.find((one) => one.hex === '1,0')).toEqual({
      hex: '1,0',
      terrain: 'grass',
      height: 1,
      level: 1,
      elevation: 1.5,
    })
  })
})

describe('the projection as data', () => {
  it('gives equal output for equal input', () => {
    expect(project(snapshot())).toEqual(project(structuredClone(snapshot())))
  })

  it('survives JSON unchanged', () => {
    const view = project()
    expect(JSON.parse(JSON.stringify(view))).toEqual(view)
  })

  it('lists hexes in a fixed order whatever order they were found in', () => {
    const explored = project().explored
    const reversed = snapshot()
    reversed.fogEdits = [...reversed.fogEdits].reverse()
    expect(project(reversed).explored).toEqual(explored)
  })

  it('shares nothing with the snapshot it came from', () => {
    const map = snapshot()
    const view = project(map)
    view.entities[0].name = 'changed'
    view.queue[0].action = { kind: 'wait' }
    expect(map.entities[0].name).toBe('party')
    expect(map.queue[0].action.kind).toBe('move')
  })
})

describe('against the store', () => {
  it("matches the player view's fog, whichever view the DM is in", () => {
    setActivePinia(createPinia())
    const store = useHexMapStore()
    store.setTiles(flatTiles(6))
    store.setEntitySight(store.selectedId, 2)
    store.select({ q: 0, r: 0 })
    store.select({ q: 4, r: 0 })

    const spy = store.addEntity('the spy', 'npc', 'dm')!
    store.selectEntity(spy.id)
    store.select({ q: -4, r: 0 })
    store.select({ q: -4, r: 3 })
    for (let i = 0; i < 3; i++) store.advanceTurn()
    store.selectEntity(store.entities[0].id)

    store.dmView = false
    const known = [...store.known].sort()
    const view = projectForPlayers(store.snapshot, store.field)
    expect([...view.explored].sort()).toEqual(known)
    expect([...view.visible].sort()).toEqual([...store.visibleToPlayers].sort())

    store.dmView = true
    expect(store.known.has('-4,3')).toBe(true)
    expect(projectForPlayers(store.snapshot, store.field).explored).toEqual(view.explored)
  })
})

describe('the reveal', () => {
  it('is sent, so a player map knows to draw no fog at all', () => {
    expect(project().revealed).toBe(false)
    expect(project({ ...snapshot(), revealed: true }).revealed).toBe(true)
  })
})

describe('a projector', () => {
  type Store = ReturnType<typeof useHexMapStore>

  const crawl = (): Store => {
    setActivePinia(createPinia())
    const store = useHexMapStore()
    store.setTiles(flatTiles(9))
    store.setEntitySight(store.selectedId, 2)
    store.select({ q: 0, r: 0 })
    store.select({ q: 6, r: 0 })
    const spy = store.addEntity('the spy', 'npc', 'dm')!
    store.selectEntity(spy.id)
    store.select({ q: -4, r: 0 })
    store.select({ q: -4, r: 4 })
    store.selectEntity(store.entities[0].id)
    return store
  }

  /** The answer the projector gives is the one worked out from scratch. */
  const expectInStep = (store: Store, project: ReturnType<typeof createProjector>): void => {
    expect(project(store.snapshot, store.field)).toEqual(
      projectForPlayers(store.snapshot, store.field),
    )
  }

  it('answers as projectForPlayers does while the crawl walks on', () => {
    const store = crawl()
    const project = createProjector()
    expectInStep(store, project)
    for (let i = 0; i < 4; i++) {
      store.advanceTurn()
      expectInStep(store, project)
    }
  })

  it('answers as projectForPlayers does after a rewind and a different turn', () => {
    const store = crawl()
    const project = createProjector()
    for (let i = 0; i < 3; i++) store.advanceTurn()
    expectInStep(store, project)
    store.rewindTurn()
    store.rewindTurn()
    expectInStep(store, project)
    store.select({ q: 0, r: 5 })
    store.advanceTurn()
    expectInStep(store, project)
    store.advanceTurn()
    expectInStep(store, project)
  })

  it('answers as projectForPlayers does when what the entities see changes', () => {
    const store = crawl()
    const project = createProjector()
    for (let i = 0; i < 2; i++) store.advanceTurn()
    expectInStep(store, project)
    store.setEntitySight(store.selectedId, 4)
    expectInStep(store, project)
    store.entities = store.entities.map((one) => ({ ...one, hidden: false }))
    expectInStep(store, project)
    store.entities = store.entities.map((one) => ({ ...one, hidden: one.owner === 'dm' }))
    expectInStep(store, project)
  })

  it('answers as projectForPlayers does over fog edits, a reveal and new ground', () => {
    const store = crawl()
    const project = createProjector()
    store.advanceTurn()
    store.fogEdits = { revealed: new Set(['-9,0']), hidden: new Set(['1,0']) }
    expectInStep(store, project)
    store.setRevealed(true)
    expectInStep(store, project)
    expectInStep(store, project)
    store.setRevealed(false)
    expectInStep(store, project)
    store.setTiles(flatTiles(7))
    expectInStep(store, project)
  })

  it('shares nothing with the snapshot it was given', () => {
    const store = crawl()
    const project = createProjector()
    store.advanceTurn()
    const map = store.snapshot
    const view = project(map, store.field)
    expect(view.record.some((row) => map.record.includes(row))).toBe(false)
    expect(view.entities.some((one) => map.entities.includes(one))).toBe(false)
  })
})

describe('what a visible DM-owned entity gives away', () => {
  const dmEntity = (id: string): Entity => ({ ...entity(id, 'npc', true), hidden: false })
  const row = (
    entityId: string,
    from: HexKey,
    to: HexKey,
    entered: HexKey[],
  ): MapSnapshot['record'][number] => ({
    turn: 0,
    entityId,
    kind: 'move',
    from,
    to,
    entered,
    spent: 1,
    carry: 0,
  })

  const withNpcs = (): MapSnapshot => {
    const map = snapshot()
    map.entities = [...map.entities, dmEntity('guard'), dmEntity('lurker')]
    map.origins = [
      ...map.origins,
      { entityId: 'guard', turn: 0, hex: '2,0' },
      { entityId: 'lurker', turn: 0, hex: '-7,0' },
    ]
    map.states = [
      ...map.states,
      { turn: 0, entityId: 'guard', ...still, at: '2,0', pending: ['3,0'], waypoints: ['3,0'] },
      { turn: 0, entityId: 'lurker', ...still, at: '-7,0', pending: ['-7,1'], waypoints: ['-7,1'] },
    ]
    map.queue = [
      ...map.queue,
      { entityId: 'guard', action: { kind: 'move', route: ['3,0'], waypoints: ['3,0'] } },
      { entityId: 'lurker', action: { kind: 'wait' } },
    ]
    return map
  }

  it('sends no queued, pending or waypoint route of it, and keeps the players own', () => {
    const view = project(withNpcs())
    expect(view.entities.map((one) => one.id)).toContain('guard')
    expect(view.queue.map((one) => one.entityId)).toEqual(['party'])
    expect(view.states.find((one) => one.entityId === 'guard')).toMatchObject({
      at: '2,0',
      pending: [],
      waypoints: [],
    })
    expect(JSON.stringify(view)).not.toContain('"3,0"]')

    const map = withNpcs()
    map.states = map.states.map((one) =>
      one.entityId === 'party' ? { ...one, pending: ['2,0'], waypoints: ['2,0'] } : one,
    )
    expect(project(map).states.find((one) => one.entityId === 'party')).toMatchObject({
      pending: ['2,0'],
      waypoints: ['2,0'],
    })
  })

  it('sends no origin of it placed in a later turn', () => {
    const map = withNpcs()
    map.origins = map.origins.map((one) => (one.entityId === 'lurker' ? { ...one, turn: 5 } : one))
    map.states = map.states.filter((one) => one.entityId !== 'lurker')
    const view = project(map)
    expect(view.explored).not.toContain('-7,0')
    expect(view.origins.some((one) => one.entityId === 'lurker')).toBe(false)
    expect(view.origins.some((one) => one.entityId === 'guard')).toBe(true)
  })

  it('gives players no sight from a hex the DM hid by hand', () => {
    const map = withNpcs()
    map.entities = map.entities.map((one) => (one.id === 'lurker' ? { ...one, sight: 2 } : one))
    const open = project(map)
    expect(open.visible).toContain('-7,0')
    map.fogEdits = [{ hex: '-7,0', revealed: false }]
    const view = project(map)
    for (const hex of ['-7,0', '-6,0', '-8,0', '-7,1', '-7,-1'])
      expect(view.visible).not.toContain(hex)
    expect(view.explored).not.toContain('-7,0')
    expect(view.tiles.some((one) => one.hex === '-7,0')).toBe(false)
  })

  it('keeps a projector right when an owner flips on a hex hidden by hand', () => {
    const map = withNpcs()
    map.fogEdits = [{ hex: '-7,0', revealed: false }]
    map.entities = map.entities.map((one) =>
      one.id === 'lurker' ? { ...one, owner: 'player', sight: 2 } : one,
    )
    const projector = createProjector()
    expect(projector(map, field).explored).toContain('-6,0')
    map.entities = map.entities.map((one) => (one.id === 'lurker' ? { ...one, owner: 'dm' } : one))
    expect(projector(map, field).explored).toEqual(project(map).explored)
    expect(projector(map, field).explored).not.toContain('-6,0')
    map.entities = map.entities.map((one) =>
      one.id === 'lurker' ? { ...one, owner: 'player' } : one,
    )
    expect(projector(map, field).explored).toEqual(project(map).explored)
  })

  it('sends no position of it inside a hex the DM hid by hand', () => {
    const map = withNpcs()
    map.fogEdits = [{ hex: '2,0', revealed: false }]
    map.record = [
      ...map.record,
      row('guard', '1,0', '2,0', ['2,0']),
      row('guard', '2,0', '1,0', ['1,0']),
      row('guard', '1,0', '1,1', ['2,0', '1,1']),
    ]
    const view = project(map)
    expect(view.explored).not.toContain('2,0')
    expect(view.states.find((one) => one.entityId === 'guard')?.at).toBeNull()
    expect(view.origins.some((one) => one.entityId === 'guard')).toBe(false)
    const rows = view.record.filter((one) => one.entityId === 'guard')
    expect(rows.map((one) => one.entered)).toEqual([['1,1']])
    expect(rows.every((one) => one.from !== '2,0' && one.to !== '2,0')).toBe(true)
  })

  it('leaves a player-owned entity as it is, hand-hidden hex or not', () => {
    const map = withNpcs()
    map.fogEdits = [{ hex: '1,0', revealed: false }]
    const before = project(withNpcs())
    const view = project(map)
    const mine = <T extends { entityId: string }>(rows: T[]): T[] =>
      rows.filter((one) => one.entityId === 'party')
    expect(mine(view.states)).toEqual(mine(before.states))
    expect(mine(view.origins)).toEqual(mine(before.origins))
    expect(mine(view.record)).toEqual(mine(before.record))
    expect(mine(view.queue)).toEqual(mine(before.queue))
    expect(view.states.find((one) => one.entityId === 'party')?.at).toBe('1,0')
  })
})

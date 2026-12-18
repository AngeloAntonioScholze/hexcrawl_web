import type { Database } from '@sqlite.org/sqlite-wasm'
import { beforeEach, describe, expect, it } from 'vitest'
import type { Entity } from '../entities/entity'
import type { HexKey } from '../hex/coords'
import type { Viewer } from '../session/permissions'
import type { JournalEntry } from '../stores/journal'
import { DEFAULT_RESOURCE_SPACING, defaultResourceChances } from '../terrain/resources'
import { createJournalSync } from './mapSession'
import { loadSnapshot, saveSnapshot, type MapBody, type MapSnapshot } from './mapState'
import { migrate, schemaVersion, SCHEMA_VERSION } from './schema'
import { openMemoryDatabase } from './sqlite'

const party: Entity = {
  id: 'party-1',
  name: 'the party',
  kind: 'party',
  owner: 'player',
  color: '#e0b25a',
  pacePerTurn: 1,
  sight: 5,
  darkvision: false,
  hidden: false,
  hostile: false,
}

const caravan: Entity = {
  id: 'caravan-1',
  name: 'the caravan',
  kind: 'caravan',
  owner: 'dm',
  color: '#6fa8dc',
  pacePerTurn: 0.5,
  sight: 4,
  darkvision: true,
  hidden: true,
  hostile: true,
  portrait: 'dusk-road',
}

const entry = (id: string, who: Viewer = { role: 'dm' }): JournalEntry => ({
  id,
  who,
  cause: 'action',
  turn: 1,
  at: 1700000000000,
  changes: [
    { target: 'notes', key: '0,0', old: null, new: id },
    {
      target: 'frames',
      at: 0,
      old: [{ records: [], states: { 'party-1': { at: '0,0' } } }],
      new: 1,
    },
  ],
})

const snapshot = (patch: Partial<MapSnapshot> = {}): MapSnapshot => ({
  tableId: 'a1b2c3d4e5f60718293a4b5c6d7e8f90',
  terrain: { seed: 4242, scale: 65, seaLevel: -0.15, relief: 9.5, style: 'pangaea' },
  worldRadius: 150,
  fog: false,
  revealed: true,
  fogSeeThrough: true,
  playerReachCapped: false,
  showSight: true,
  showHistory: true,
  turn: 2,
  selectedId: party.id,
  entities: [party, caravan],
  origins: [{ entityId: party.id, turn: 0, hex: '0,0' as HexKey }],
  record: [
    {
      turn: 0,
      entityId: party.id,
      kind: 'move',
      from: '0,0' as HexKey,
      to: '1,0' as HexKey,
      entered: ['1,0'] as HexKey[],
      spent: 1,
      carry: 0,
    },
    {
      turn: 1,
      entityId: party.id,
      kind: 'move',
      from: '1,0' as HexKey,
      to: '1,-1' as HexKey,
      entered: ['1,-1'] as HexKey[],
      spent: 1,
      carry: 0,
    },
  ],
  states: [
    {
      turn: 0,
      entityId: party.id,
      at: '1,0' as HexKey,
      carry: 0,
      pending: ['1,-1'] as HexKey[],
      waypoints: ['1,-1'] as HexKey[],
      riding: null,
    },
    {
      turn: 1,
      entityId: party.id,
      at: '1,-1' as HexKey,
      carry: 0,
      pending: [],
      waypoints: [],
      riding: caravan.id,
    },
  ],
  queue: [
    {
      entityId: party.id,
      action: {
        kind: 'move',
        route: ['1,-1', '2,-1', '3,-1'] as HexKey[],
        waypoints: ['2,-1', '3,-1'] as HexKey[],
      },
    },
  ],
  supplies: [
    { entityId: caravan.id, turn: 0, food: 40, gold: 120 },
    { entityId: caravan.id, turn: 2, food: 35, gold: 120 },
  ],
  abilities: [
    {
      entityId: party.id,
      strength: 16,
      dexterity: 12,
      constitution: 14,
      intelligence: 8,
      wisdom: 10,
      charisma: 3,
    },
  ],
  notes: [
    { hex: '0,0' as HexKey, text: 'ruined watchtower' },
    { hex: '1,0' as HexKey, text: 'smells of smoke' },
  ],
  events: [
    { hex: '1,0' as HexKey, id: 'event-2', title: 'ambush', description: 'goblins' },
    { hex: '1,0' as HexKey, id: 'event-1', title: 'storm', description: 'a long night' },
    { hex: '0,0' as HexKey, id: 'event-3', title: 'omen', description: '' },
    { hex: '0,0' as HexKey, id: 'event-4', title: 'wolves', description: 'a pack', turn: 2 },
  ],
  locations: [
    { hex: '0,0' as HexKey, id: 'loc-b', name: 'Oakvale', kind: 'village', description: 'quiet' },
    { hex: '0,0' as HexKey, id: 'loc-a', name: 'the well', kind: 'landmark', description: '' },
  ],
  merchants: [
    { id: 'merchant-b', caravanId: caravan.id, name: 'Bram', type: 'smith', level: 10 },
    { id: 'merchant-a', caravanId: caravan.id, name: 'Mira', type: 'doctor', level: 1 },
  ],
  items: [
    { id: 'item-b', ownerId: caravan.id, name: 'rope', quantity: 3, notes: '50 ft', weight: 2.5 },
    { id: 'item-a', ownerId: party.id, name: 'torch', quantity: 6, notes: '', weight: null },
  ],
  catalogOverrides: [
    { id: 'smith.sharpen', op: 'edit', patch: { price: '12 gp', level: 5, materials: [] } },
    {
      id: 'mage.custom-0f0f0f0f',
      op: 'add',
      entry: {
        id: 'mage.custom-0f0f0f0f',
        merchant: 'mage',
        level: 7,
        kind: 'service',
        name: 'Scry',
        description: 'Shows a far hex.',
        price: '200 gp',
        materials: ['crystal'],
      },
    },
    { id: 'smith.armour', op: 'remove' },
  ],
  resources: [
    { id: 'res-2', hex: '2,0' as HexKey, type: 'timber', origin: 'generated' },
    { id: 'res-1', hex: '-3,1' as HexKey, type: 'iron', origin: 'manual' },
  ],
  resourceChances: { ...defaultResourceChances(), forest: 0.2, peaks: 0 },
  resourceSpacing: 6,
  fogEdits: [
    { hex: '4,-2' as HexKey, revealed: true },
    { hex: '0,0' as HexKey, revealed: false },
  ],
  encounterOverrides: [
    { kind: 'change', id: 'forest.wolves', change: { weight: 6, when: 'night' } },
    { kind: 'remove', id: 'grass.bandits' },
    {
      kind: 'add',
      entry: {
        id: 'enc-1',
        terrain: 'sand',
        when: 'day',
        weight: 2,
        title: 'Sphinx',
        description: 'asks a riddle',
      },
    },
  ],
  roads: [
    { a: '0,0' as HexKey, b: '1,0' as HexKey },
    { a: '1,0' as HexKey, b: '2,-1' as HexKey },
  ],
  rivers: [
    { a: '0,1' as HexKey, b: '1,0' as HexKey },
    { a: '1,0' as HexKey, b: '1,1' as HexKey },
  ],
  terrainOverrides: [
    { hex: '-2,1' as HexKey, terrain: 'peaks' },
    { hex: '3,0' as HexKey, terrain: 'water' },
  ],
  seats: [
    { name: 'Tom', entityId: 'caravan-1' },
    { name: 'Mira', entityId: 'party-1' },
  ],
  seatSecrets: [
    { name: 'Tom', secret: '0123456789abcdef0123456789abcdef' },
    { name: 'Mira', secret: 'fedcba9876543210fedcba9876543210' },
  ],
  characters: [{ entityId: 'party-1', purse: 45, level: 2 }],
  journal: [entry('j1', { role: 'dm' }), entry('j2', { role: 'player', plays: ['party-1'] })],
  ...patch,
})

let db: Database

beforeEach(async () => {
  db = await openMemoryDatabase()
  migrate(db)
})

describe('schema', () => {
  it('stamps the database with the version it migrated to', () => {
    expect(schemaVersion(db)).toBe(SCHEMA_VERSION)
  })

  // The save file in a browser predates each new table, so the walk forward
  // from an older version has to keep working, not just a build from scratch.
  it('carries an older database forward', async () => {
    const old = await openMemoryDatabase()
    old.exec(`
      CREATE TABLE map (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        seed INTEGER NOT NULL, scale REAL NOT NULL, sea_level REAL NOT NULL, relief REAL NOT NULL,
        start_hex TEXT, goal_hex TEXT, allow_water INTEGER NOT NULL, fog INTEGER NOT NULL,
        show_sight INTEGER NOT NULL, sight INTEGER NOT NULL, speed INTEGER NOT NULL
      );
      CREATE TABLE explored (hex TEXT PRIMARY KEY) WITHOUT ROWID;
      INSERT INTO map VALUES (1, 7, 55, 0, 7, '1,1', NULL, 0, 1, 0, 5, 0);
      INSERT INTO explored VALUES ('1,1');
      PRAGMA user_version = 1;
    `)

    migrate(old)

    expect(schemaVersion(old)).toBe(SCHEMA_VERSION)
    const loaded = loadSnapshot(old)!
    expect(loaded.terrain.seed).toBe(7)
    expect(loaded.terrain.style).toBe('classic')
    expect(loaded.worldRadius).toBe(150)
    expect(loaded.turn).toBe(0)
    expect(loaded.entities).toEqual([])
    expect(loaded.record).toEqual([])
    expect(loaded.merchants).toEqual([])
    expect(loaded.items).toEqual([])
    expect(loaded.supplies).toEqual([])
    expect(loaded.abilities).toEqual([])
    expect(loaded.catalogOverrides).toEqual([])
    expect(loaded.resources).toEqual([])
    expect(loaded.resourceChances).toEqual(defaultResourceChances())
    expect(loaded.resourceSpacing).toBe(DEFAULT_RESOURCE_SPACING)
    expect(loaded.fogEdits).toEqual([])
    expect(loaded.encounterOverrides).toEqual([])
    expect(loaded.roads).toEqual([])
    expect(loaded.rivers).toEqual([])
    expect(loaded.terrainOverrides).toEqual([])
    expect(loaded.seats).toEqual([])
    expect(loaded.seatSecrets).toEqual([])
    expect(loaded.tableId).toMatch(/^[0-9a-f]{32}$/)
    expect(loaded.playerReachCapped).toBe(true)
    expect(loaded.characters).toEqual([])
    expect(loaded.journal).toEqual([])

    saveSnapshot(old, snapshot())
    expect(loadSnapshot(old)!.turn).toBe(2)
  })

  it('gives an entity saved before darkvision existed none', () => {
    saveSnapshot(db, snapshot({ entities: [] }))
    db.exec(`
      INSERT INTO entity (id, ord, name, kind, owner, color, pace, sight, hidden)
      VALUES ('party-1', 0, 'the party', 'party', 'player', '#e0b25a', 1, 5, 0)
    `)

    expect(loadSnapshot(db)!.entities[0].darkvision).toBe(false)
  })

  it("makes an entity saved before hostility nobody's foe", () => {
    saveSnapshot(db, snapshot({ entities: [] }))
    db.exec(`
      ALTER TABLE entity DROP COLUMN hostile;
      DROP TABLE journal;
      DROP TABLE seat_secret;
      ALTER TABLE map DROP COLUMN table_id;
      PRAGMA user_version = ${SCHEMA_VERSION - 3};
      INSERT INTO entity (id, ord, name, kind, owner, color, pace, sight, hidden, darkvision)
      VALUES ('caravan-1', 0, 'the caravan', 'caravan', 'dm', '#6fa8dc', 1, 5, 0, 0)
    `)

    migrate(db)

    expect(schemaVersion(db)).toBe(SCHEMA_VERSION)
    expect(loadSnapshot(db)!.entities[0].hostile).toBe(false)
  })

  it('opens a database saved before the journal with an empty one', () => {
    saveSnapshot(db, snapshot())
    db.exec(`
      DROP TABLE journal;
      DROP TABLE seat_secret;
      ALTER TABLE map DROP COLUMN table_id;
      PRAGMA user_version = ${SCHEMA_VERSION - 2};
    `)

    migrate(db)

    expect(schemaVersion(db)).toBe(SCHEMA_VERSION)
    expect(loadSnapshot(db)!.journal).toEqual([])
  })

  it('opens a database saved before seat secrets as a table of its own, its seats kept', () => {
    saveSnapshot(db, snapshot())
    db.exec(`
      DROP TABLE seat_secret;
      ALTER TABLE map DROP COLUMN table_id;
      PRAGMA user_version = ${SCHEMA_VERSION - 1};
    `)

    migrate(db)

    expect(schemaVersion(db)).toBe(SCHEMA_VERSION)
    const loaded = loadSnapshot(db)!
    expect(loaded.seatSecrets).toEqual([])
    expect(loaded.seats).toEqual(snapshot().seats)
    expect(loaded.tableId).toMatch(/^[0-9a-f]{32}$/)
    expect(loaded.tableId).not.toBe(snapshot().tableId)
    expect(loadSnapshot(db)!.tableId).toBe(loaded.tableId)
  })

  it('leaves an already current database alone', () => {
    saveSnapshot(db, snapshot())
    migrate(db)

    expect(loadSnapshot(db)?.turn).toBe(2)
  })
})

describe('map state', () => {
  it('has nothing to load out of a fresh database', () => {
    expect(loadSnapshot(db)).toBeNull()
  })

  it('round-trips every field of a session', () => {
    const saved = snapshot()
    saveSnapshot(db, saved)

    const loaded = loadSnapshot(db)!

    expect(loaded.terrain).toEqual(saved.terrain)
    expect(loaded.worldRadius).toBe(150)
    expect(loaded.fog).toBe(false)
    expect(loaded.showSight).toBe(true)
    expect(loaded.showHistory).toBe(true)
    expect(loaded.turn).toBe(2)
    expect(loaded.selectedId).toBe(party.id)
    expect(loaded.entities).toEqual(saved.entities)
    expect(loaded.origins).toEqual(saved.origins)
    expect(loaded.record).toEqual(saved.record)
    expect(loaded.states).toEqual(saved.states)
    expect(loaded.queue).toEqual(saved.queue)
  })

  it('round-trips a ship and the party riding in it', () => {
    const ship: Entity = { ...caravan, id: 'ship-1', kind: 'ship', pacePerTurn: 3, sight: 7 }
    const saved = snapshot({
      entities: [party, ship],
      states: [
        {
          turn: 0,
          entityId: party.id,
          at: '1,0' as HexKey,
          carry: 0,
          pending: [],
          waypoints: [],
          riding: ship.id,
        },
      ],
    })
    saveSnapshot(db, saved)

    const loaded = loadSnapshot(db)!

    expect(loaded.entities).toEqual([party, ship])
    expect(loaded.states).toEqual(saved.states)
  })

  it('keeps a crawl that has not started yet', () => {
    saveSnapshot(db, snapshot({ turn: 0, origins: [], record: [], states: [], queue: [] }))

    const loaded = loadSnapshot(db)!

    expect(loaded.turn).toBe(0)
    expect(loaded.origins).toEqual([])
    expect(loaded.record).toEqual([])
    expect(loaded.queue).toEqual([])
  })

  it('replaces the last save rather than piling up beside it', () => {
    saveSnapshot(db, snapshot())
    saveSnapshot(db, snapshot({ turn: 5 }))

    expect(db.selectValue('SELECT count(*) FROM map')).toBe(1)
    expect(loadSnapshot(db)!.turn).toBe(5)
  })

  // A rewind cuts the record back, so a save that only ever added rows would
  // hand a crawl back the future it had turned away from.
  it('lets the record shrink when the crawl is wound back', () => {
    saveSnapshot(db, snapshot())
    const shorter = snapshot()
    saveSnapshot(db, {
      ...shorter,
      turn: 1,
      record: shorter.record.slice(0, 1),
      states: shorter.states.slice(0, 1),
    })

    const loaded = loadSnapshot(db)!
    expect(loaded.record).toHaveLength(1)
    expect(loaded.states).toHaveLength(1)
    expect(db.selectValue('SELECT count(*) FROM turn')).toBe(1)
  })

  it('round-trips what each hex holds, keeping the order things were added', () => {
    const saved = snapshot()
    saveSnapshot(db, saved)

    const loaded = loadSnapshot(db)!

    expect(loaded.notes).toEqual(expect.arrayContaining([...saved.notes]))
    expect(loaded.notes).toHaveLength(saved.notes.length)
    expect(loaded.events).toEqual(saved.events)
    expect(loaded.locations).toEqual(saved.locations)
  })

  it('round-trips the resources in the order they were placed, and their odds', () => {
    const saved = snapshot()
    saveSnapshot(db, saved)

    const loaded = loadSnapshot(db)!

    expect(loaded.resources).toEqual(saved.resources)
    expect(loaded.resourceChances).toEqual(saved.resourceChances)
    expect(loaded.resourceSpacing).toBe(6)
  })

  it("round-trips the DM's fog edits, and lets them be cleared", () => {
    saveSnapshot(db, snapshot())
    const loaded = loadSnapshot(db)!.fogEdits
    expect(loaded).toHaveLength(2)
    expect(loaded).toEqual(expect.arrayContaining([...snapshot().fogEdits]))

    saveSnapshot(db, snapshot({ fogEdits: [] }))
    expect(loadSnapshot(db)!.fogEdits).toEqual([])
  })

  it('round-trips the encounter overrides in the order they were made', () => {
    const saved = snapshot()
    saveSnapshot(db, saved)
    expect(loadSnapshot(db)!.encounterOverrides).toEqual(saved.encounterOverrides)

    saveSnapshot(db, snapshot({ encounterOverrides: [] }))
    expect(loadSnapshot(db)!.encounterOverrides).toEqual([])
  })

  it('round-trips the roads', () => {
    const saved = snapshot()
    saveSnapshot(db, saved)

    expect(loadSnapshot(db)!.roads).toEqual(saved.roads)
  })

  it('lets the roads be torn up', () => {
    saveSnapshot(db, snapshot())
    saveSnapshot(db, snapshot({ roads: [] }))

    expect(loadSnapshot(db)!.roads).toEqual([])
  })

  it('round-trips the rivers', () => {
    const saved = snapshot()
    saveSnapshot(db, saved)

    expect(loadSnapshot(db)!.rivers).toEqual(saved.rivers)
  })

  it('lets the rivers be taken up', () => {
    saveSnapshot(db, snapshot())
    saveSnapshot(db, snapshot({ rivers: [] }))

    expect(loadSnapshot(db)!.rivers).toEqual([])
  })

  it('lets the resources be cleared off the map', () => {
    saveSnapshot(db, snapshot())
    saveSnapshot(db, snapshot({ resources: [] }))

    expect(loadSnapshot(db)!.resources).toEqual([])
  })

  it('keeps a map with nothing written on it', () => {
    saveSnapshot(db, snapshot())
    saveSnapshot(db, snapshot({ notes: [], events: [], locations: [] }))

    const loaded = loadSnapshot(db)!

    expect(loaded.notes).toEqual([])
    expect(loaded.events).toEqual([])
    expect(loaded.locations).toEqual([])
  })

  it('round-trips a caravan crew in the order it was taken on', () => {
    const saved = snapshot()
    saveSnapshot(db, saved)

    expect(loadSnapshot(db)!.merchants).toEqual(saved.merchants)

    saveSnapshot(db, snapshot({ merchants: [] }))
    expect(loadSnapshot(db)!.merchants).toEqual([])
  })

  it('round-trips every inventory in the order it was added, weighed or not', () => {
    const saved = snapshot()
    saveSnapshot(db, saved)

    expect(loadSnapshot(db)!.items).toEqual(saved.items)

    saveSnapshot(db, snapshot({ items: [] }))
    expect(loadSnapshot(db)!.items).toEqual([])
  })

  it("round-trips a caravan's stores turn by turn, and lets them shrink", () => {
    const saved = snapshot()
    saveSnapshot(db, saved)

    expect(loadSnapshot(db)!.supplies).toEqual(saved.supplies)

    saveSnapshot(db, snapshot({ supplies: saved.supplies.slice(0, 1) }))
    expect(loadSnapshot(db)!.supplies).toEqual(saved.supplies.slice(0, 1))
  })

  it('round-trips the scores written down, and lets them be wiped', () => {
    const saved = snapshot()
    saveSnapshot(db, saved)

    expect(loadSnapshot(db)!.abilities).toEqual(saved.abilities)

    saveSnapshot(db, snapshot({ abilities: [] }))
    expect(loadSnapshot(db)!.abilities).toEqual([])
  })

  it('round-trips the catalog changes in the order they were made', () => {
    const saved = snapshot()
    saveSnapshot(db, saved)

    expect(loadSnapshot(db)!.catalogOverrides).toEqual(saved.catalogOverrides)

    saveSnapshot(db, snapshot({ catalogOverrides: [] }))
    expect(loadSnapshot(db)!.catalogOverrides).toEqual([])
  })

  it('round-trips the painted ground, and lets it be wiped', () => {
    const saved = snapshot()
    saveSnapshot(db, saved)

    expect(loadSnapshot(db)!.terrainOverrides).toEqual(saved.terrainOverrides)

    saveSnapshot(db, snapshot({ terrainOverrides: [] }))
    expect(loadSnapshot(db)!.terrainOverrides).toEqual([])
  })

  it('round-trips the seats in the order players were seated', () => {
    const saved = snapshot()
    saveSnapshot(db, saved)

    expect(loadSnapshot(db)!.seats).toEqual(saved.seats)

    saveSnapshot(db, snapshot({ seats: [] }))
    expect(loadSnapshot(db)!.seats).toEqual([])
  })

  it('round-trips the seat secrets in the order handed out', () => {
    const saved = snapshot()
    saveSnapshot(db, saved)

    expect(loadSnapshot(db)!.seatSecrets).toEqual(saved.seatSecrets)

    saveSnapshot(db, snapshot({ seatSecrets: [] }))
    expect(loadSnapshot(db)!.seatSecrets).toEqual([])
  })

  it('round-trips every purse and level in the order first edited', () => {
    const characters = [
      { entityId: 'npc-1', purse: 999999, level: 20 },
      { entityId: 'party-1', purse: 0, level: 1 },
    ]
    saveSnapshot(db, snapshot({ characters }))

    expect(loadSnapshot(db)!.characters).toEqual(characters)

    saveSnapshot(db, snapshot({ characters: [] }))
    expect(loadSnapshot(db)!.characters).toEqual([])
  })

  it('round-trips the journal, who made each change included', () => {
    const saved = snapshot()
    saveSnapshot(db, saved)

    expect(loadSnapshot(db)!.journal).toEqual(saved.journal)
  })

  it('writes only the journal tail it is sent, keeping the rows before it', () => {
    saveSnapshot(db, snapshot({ journal: [entry('a'), entry('b')] }))
    db.exec("UPDATE journal SET cause = 'redo' WHERE id = 'a'")

    saveSnapshot(db, snapshot(), { from: 1, entries: [entry('c'), entry('d')] })

    const loaded = loadSnapshot(db)!.journal
    expect(loaded.map((one) => one.id)).toEqual(['a', 'c', 'd'])
    expect(loaded[0].cause).toBe('redo')
  })

  it('drops the last journal row when the tail is empty', () => {
    saveSnapshot(db, snapshot({ journal: [entry('a'), entry('b')] }))
    saveSnapshot(db, snapshot(), { from: 1, entries: [] })
    expect(loadSnapshot(db)!.journal.map((one) => one.id)).toEqual(['a'])
  })

  it('refuses a tail that starts past the end of the saved journal', () => {
    saveSnapshot(db, snapshot({ journal: [entry('a')] }))
    expect(() => saveSnapshot(db, snapshot(), { from: 3, entries: [entry('z')] })).toThrow(
      /shorter/,
    )
    expect(loadSnapshot(db)!.journal.map((one) => one.id)).toEqual(['a'])
  })

  it('refuses a save with neither a journal nor a tail, leaving the saved journal alone', () => {
    saveSnapshot(db, snapshot({ journal: [entry('a')] }))
    const body: Partial<MapSnapshot> = snapshot()
    delete body.journal
    // @ts-expect-error a body without a journal must come with a tail
    expect(() => saveSnapshot(db, body as MapBody)).toThrow(/journal tail/)
    expect(loadSnapshot(db)!.journal.map((one) => one.id)).toEqual(['a'])
  })

  it.each([-1, 1.5, Number.NaN])('refuses a tail that starts at %s', (from) => {
    saveSnapshot(db, snapshot({ journal: [entry('a'), entry('b')] }))
    expect(() => saveSnapshot(db, snapshot(), { from, entries: [entry('z')] })).toThrow(/tail/)
    expect(loadSnapshot(db)!.journal.map((one) => one.id)).toEqual(['a', 'b'])
  })

  it('keeps the journal right through overlapping saves and a map switch', async () => {
    const other = await openMemoryDatabase()
    migrate(other)
    saveSnapshot(other, snapshot({ journal: [entry('x'), entry('y'), entry('z')] }))

    const sync = createJournalSync()
    const first = sync.tail([entry('a'), entry('b')])
    const second = sync.tail([entry('a'), entry('b'), entry('c')])
    saveSnapshot(db, snapshot(), first)
    saveSnapshot(db, snapshot(), second)
    sync.confirm(first)
    sync.confirm(second)
    expect(loadSnapshot(db)!.journal.map((one) => one.id)).toEqual(['a', 'b', 'c'])

    const opened = loadSnapshot(other)!
    sync.reset(opened.journal.length)
    const next = sync.tail([...opened.journal, entry('w')])
    expect(next.from).toBe(2)
    saveSnapshot(other, snapshot(), next)
    sync.confirm(next)

    expect(loadSnapshot(other)!.journal.map((one) => one.id)).toEqual(['x', 'y', 'z', 'w'])
    expect(loadSnapshot(db)!.journal.map((one) => one.id)).toEqual(['a', 'b', 'c'])
  })

  it('lets the journal be emptied', () => {
    saveSnapshot(db, snapshot())
    saveSnapshot(db, snapshot({ journal: [] }))
    expect(loadSnapshot(db)!.journal).toEqual([])
  })

  it('keeps the record in the order the turns were spent', () => {
    saveSnapshot(db, snapshot())

    expect(loadSnapshot(db)!.record.map((row) => row.turn)).toEqual([0, 1])
  })
})

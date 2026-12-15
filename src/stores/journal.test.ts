import { describe, expect, it } from 'vitest'
import type { Step } from './history'
import {
  clockName,
  createRecorder,
  diffStep,
  hexName,
  sameJson,
  summarize,
  toJson,
  whoName,
  type JournalEntry,
  type Names,
} from './journal'

const step = (
  before: Record<string, unknown>,
  after: Record<string, unknown>,
  extra: Partial<Step> = {},
): Step => ({
  slots: Object.keys(after).filter((name) => !Object.is(before[name], after[name])),
  before,
  after,
  key: null,
  cause: 'action',
  merged: false,
  ...extra,
})

describe('toJson', () => {
  it('flattens maps, sets and missing values into plain JSON', () => {
    expect(
      toJson({ a: new Map([['x', new Set(['1,2'])]]), b: undefined, c: Infinity, d: [null] }),
    ).toEqual({ a: { x: ['1,2'] }, c: null, d: [null] })
  })

  it('compares JSON by value, keys in any order', () => {
    expect(sameJson({ a: 1, b: [1, { c: 2 }] }, { b: [1, { c: 2 }], a: 1 })).toBe(true)
    expect(sameJson({ a: 1 }, { a: 1, b: null })).toBe(false)
    expect(sameJson([1], [1, 2])).toBe(false)
  })
})

describe('diffStep', () => {
  it('tells records apart by id, field by field', () => {
    const party = { id: 'p', name: 'the party', pace: 1 }
    const npc = { id: 'n', name: 'npc' }
    const ship = { id: 's', name: 'ship' }
    const changes = diffStep(
      step({ entities: [party, npc] }, { entities: [{ ...party, name: 'heroes' }, ship] }),
    )

    expect(changes).toEqual([
      { target: 'entities', key: 'n', at: 1, old: npc, new: null },
      { target: 'entities', key: 'p', field: 'name', old: 'the party', new: 'heroes' },
      { target: 'entities', key: 's', at: 1, old: null, new: ship },
    ])
  })

  it('leaves out a record that was copied but not changed', () => {
    const party = { id: 'p', name: 'a' }
    expect(diffStep(step({ entities: [party] }, { entities: [{ ...party }] }))).toEqual([])
  })

  it('tells maps apart by key', () => {
    const kept = { kind: 'wait' }
    const changes = diffStep(
      step(
        {
          queue: new Map<string, unknown>([
            ['a', kept],
            ['b', { kind: 'camp' }],
          ]),
        },
        {
          queue: new Map<string, unknown>([
            ['a', kept],
            ['c', { kind: 'wait' }],
          ]),
        },
      ),
    )
    expect(changes).toEqual([
      { target: 'queue', key: 'b', old: { kind: 'camp' }, new: null },
      { target: 'queue', key: 'c', old: null, new: { kind: 'wait' } },
    ])
  })

  it('tells a list under a key by the stretch that changed, a new key whole', () => {
    const early = { turn: 0, food: 5 }
    const changes = diffStep(
      step(
        { supplies: new Map([['c', [early, { turn: 3, food: 4 }]]]) },
        {
          supplies: new Map([
            ['c', [early, { turn: 3, food: 2 }, { turn: 4, food: 1 }]],
            ['d', [early]],
          ]),
        },
      ),
    )
    expect(changes).toEqual([
      {
        target: 'supplies',
        key: 'c',
        at: 1,
        old: [{ turn: 3, food: 4 }],
        new: [
          { turn: 3, food: 2 },
          { turn: 4, food: 1 },
        ],
      },
      { target: 'supplies', key: 'd', old: null, new: [early] },
    ])
  })

  it('tells sets by member', () => {
    expect(diffStep(step({ roads: new Set(['a', 'b']) }, { roads: new Set(['b', 'c']) }))).toEqual([
      { target: 'roads', key: 'a', old: true, new: null },
      { target: 'roads', key: 'c', old: null, new: true },
    ])
  })

  it('tells fog edits hex by hex', () => {
    const changes = diffStep(
      step(
        { fogEdits: { revealed: new Set(['1,1']), hidden: new Set(['2,2']) } },
        { fogEdits: { revealed: new Set(['2,2']), hidden: new Set<string>() } },
      ),
    )
    expect(changes).toEqual([
      { target: 'fogEdits', key: '1,1', old: 'revealed', new: null },
      { target: 'fogEdits', key: '2,2', old: 'hidden', new: 'revealed' },
    ])
  })

  it('tells plain values and named fields', () => {
    const changes = diffStep(
      step(
        { turn: 3, terrain: { seed: 1, scale: 50 } },
        { turn: 4, terrain: { seed: 2, scale: 50 } },
      ),
    )
    expect(changes).toEqual([
      { target: 'turn', old: 3, new: 4 },
      { target: 'terrain', field: 'seed', old: 1, new: 2 },
    ])
  })

  it('tells a list by the stretch that changed', () => {
    const changes = diffStep(
      step(
        { seats: [{ name: 'a' }, { name: 'b' }, { name: 'c' }] },
        { seats: [{ name: 'a' }, { name: 'x' }, { name: 'y' }, { name: 'c' }] },
      ),
    )
    expect(changes).toEqual([
      { target: 'seats', at: 1, old: [{ name: 'b' }], new: [{ name: 'x' }, { name: 'y' }] },
    ])
  })

  it('writes out dropped frames in full and counts the ones added', () => {
    const kept = { records: [], states: new Map() }
    const dropped = { records: [{ turn: 1 }], states: new Map([['p', { at: '0,0' }]]) }
    expect(
      diffStep(
        step({ frames: [kept, dropped] }, { frames: [kept, { records: [], states: new Map() }] }),
      ),
    ).toEqual([
      {
        target: 'frames',
        at: 1,
        old: [{ records: [{ turn: 1 }], states: { p: { at: '0,0' } } }],
        new: 1,
      },
    ])
  })

  it('leaves view state out', () => {
    expect(
      diffStep(step({ selectedId: 'a', roadTail: null }, { selectedId: 'b', roadTail: '1,1' })),
    ).toEqual([])
  })
})

describe('createRecorder', () => {
  const setup = (turn = 0) => {
    let journal: readonly JournalEntry[] = []
    let ids = 0
    const record = createRecorder(
      () => journal,
      (next) => {
        journal = next
      },
      () => ({ who: { role: 'player', plays: ['p'] }, turn }),
      { now: () => 1000, newId: () => `e${++ids}` },
    )
    return { record, read: () => journal }
  }

  it('writes one entry for a step that changed something journaled', () => {
    const { record, read } = setup(5)
    record(step({ notes: new Map() }, { notes: new Map([['1,1', 'hi']]) }))

    expect(read()).toEqual([
      {
        id: 'e1',
        who: { role: 'player', plays: ['p'] },
        cause: 'action',
        turn: 5,
        at: 1000,
        changes: [{ target: 'notes', key: '1,1', old: null, new: 'hi' }],
      },
    ])
  })

  it('writes nothing for a step that changed only view state', () => {
    const { record, read } = setup()
    record(step({ selectedId: 'a' }, { selectedId: 'b' }))
    expect(read()).toEqual([])
  })

  it('dates a step that moved the clock to the turn before it', () => {
    const { record, read } = setup(8)
    record(step({ turn: 7 }, { turn: 8 }))
    expect(read()[0]!.turn).toBe(7)
  })

  it('replaces the entry a merged step folds into', () => {
    const { record, read } = setup()
    record(step({ revealed: false }, { revealed: true }))
    record(step({ resourceSpacing: 5 }, { resourceSpacing: 6 }))
    record(step({ resourceSpacing: 5 }, { resourceSpacing: 7 }, { merged: true }))

    expect(read().map(({ id, changes }) => ({ id, changes }))).toEqual([
      { id: 'e1', changes: [{ target: 'revealed', old: false, new: true }] },
      { id: 'e3', changes: [{ target: 'resourceSpacing', old: 5, new: 7 }] },
    ])
  })

  it('takes out the entry when a merged step cancels it', () => {
    const { record, read } = setup()
    record(step({ resourceSpacing: 5 }, { resourceSpacing: 6 }))
    record(
      step(
        { resourceSpacing: 5 },
        { resourceSpacing: 5 },
        { merged: true, slots: ['resourceSpacing'] },
      ),
    )
    expect(read()).toEqual([])
  })

  it('does not replace an entry the step before did not write', () => {
    const { record, read } = setup()
    record(step({ revealed: false }, { revealed: true }))
    record(step({ selectedId: 'a' }, { selectedId: 'b' }))
    record(
      step(
        { selectedId: 'a', resourceSpacing: 5 },
        { selectedId: 'c', resourceSpacing: 6 },
        { merged: true },
      ),
    )

    expect(read().map(({ id }) => id)).toEqual(['e1', 'e2'])
  })

  it('keeps the cause of undo and redo', () => {
    const { record, read } = setup()
    record(step({ revealed: true }, { revealed: false }, { cause: 'undo' }))
    expect(read()[0]!.cause).toBe('undo')
  })

  it('writes where a rewind went back to on its entry, and on no other', () => {
    let journal: readonly JournalEntry[] = []
    let target: string | null = 'e0'
    const record = createRecorder(
      () => journal,
      (next) => {
        journal = next
      },
      () => ({ who: { role: 'dm' }, turn: 0, rewindTo: target }),
      { now: () => 1000, newId: () => `e${journal.length + 1}` },
    )
    record(step({ revealed: false }, { revealed: true }, { cause: 'rewind' }))
    target = null
    record(step({ revealed: true }, { revealed: false }, { cause: 'rewind' }))
    record(step({ revealed: false }, { revealed: true }))

    expect(journal.map((one) => one.rewindTo)).toEqual(['e0', null, undefined])
    expect('rewindTo' in journal[2]!).toBe(false)
  })
})

const at = (changes: JournalEntry['changes'], extra: Partial<JournalEntry> = {}): JournalEntry => ({
  id: 'x',
  who: { role: 'dm' },
  cause: 'action',
  turn: 0,
  at: 0,
  changes,
  ...extra,
})

const NAMES: Record<string, string> = { p1: 'the party', c1: 'the caravan', i1: 'rope' }
const names: Names = (id) => NAMES[id]
const line = (changes: JournalEntry['changes'], extra: Partial<JournalEntry> = {}): string =>
  summarize(at(changes, extra), names)

describe('clockName', () => {
  it('names the time of day and the day of a turn', () => {
    expect(clockName(0)).toBe('Morning, day 1')
    expect(clockName(4)).toBe('Dusk, day 1')
    expect(clockName(28)).toBe('Dusk, day 4')
    expect(clockName(14)).toBe('Late night, day 2')
  })
})

describe('hexName', () => {
  it('writes a hex key with a space and real minus signs', () => {
    expect(hexName('4,-2')).toBe('4, −2')
    expect(hexName('-3,-11')).toBe('−3, −11')
    expect(hexName('0,0')).toBe('0, 0')
  })
})

describe('whoName', () => {
  it('names the DM, a player by the first token played, or a player', () => {
    expect(whoName({ role: 'dm' }, names)).toBe('DM')
    expect(whoName({ role: 'player', plays: ['p1'] }, names)).toBe('the party')
    expect(whoName({ role: 'player', plays: ['p1', 'c1'] }, names)).toBe('the party +1')
    expect(whoName({ role: 'player', plays: [] }, names)).toBe('A player')
    expect(whoName({ role: 'player' }, names)).toBe('A player')
  })
})

describe('summarize', () => {
  it('tells the clock passing, skipping and winding back', () => {
    expect(line([{ target: 'turn', old: 3, new: 4 }])).toBe('Turn passed to Dusk, day 1')
    expect(line([{ target: 'turn', old: 0, new: 4 }])).toBe('Skipped to Dusk, day 1')
    expect(line([{ target: 'turn', old: 12, new: 4 }])).toBe('Clock wound back to Dusk, day 1')
  })

  it('tells the world size and settings', () => {
    expect(line([{ target: 'worldRadius', old: 100, new: 150 }])).toBe('World size 100 to 150')
    expect(line([{ target: 'terrain', field: 'seed', old: 1, new: 2 }])).toBe('New world seed')
    expect(line([{ target: 'terrain', field: 'scale', old: 1, new: 2 }])).toBe(
      'World settings changed',
    )
  })

  it('names an entity now on the map, else from the change, else someone', () => {
    expect(line([{ target: 'entities', key: 'p1', at: 0, old: null, new: { name: 'x' } }])).toBe(
      'Added the party',
    )
    expect(
      line([{ target: 'entities', key: 'gone', at: 0, old: { name: 'the wolf' }, new: null }]),
    ).toBe('Removed the wolf')
    expect(line([{ target: 'entities', key: 'gone', at: 0, old: {}, new: null }])).toBe(
      'Removed someone',
    )
  })

  it('lists up to two edited entity fields by label, then how many more', () => {
    const edit = (field: string) => ({ target: 'entities', key: 'p1', field, old: 1, new: 2 })
    expect(line([edit('color'), edit('pacePerTurn')])).toBe('Edited the party: colour, pace')
    expect(line([edit('portrait'), edit('hidden'), edit('sight'), edit('name')])).toBe(
      'Edited the party: bust, hidden +2',
    )
    expect(line([edit('name'), { ...edit('name'), key: 'c1' }])).toBe('Edited 2 entities')
  })

  it('tells placing, orders and sheets by whose they are', () => {
    expect(line([{ target: 'origins', key: 'p1', old: null, new: { turn: 0, hex: '1,-2' } }])).toBe(
      'Placed the party at 1, −2',
    )
    expect(line([{ target: 'origins', key: 'p1', old: { turn: 0, hex: '1,1' }, new: null }])).toBe(
      'Took the party off the map',
    )
    expect(
      line([
        { target: 'origins', key: 'p1', old: null, new: { turn: 0, hex: '1,1' } },
        { target: 'origins', key: 'c1', old: null, new: { turn: 0, hex: '1,2' } },
      ]),
    ).toBe('Placed 2 entities')
    expect(line([{ target: 'queue', key: 'p1', old: null, new: ['go'] }])).toBe(
      'Orders for the party',
    )
    expect(line([{ target: 'queue', key: 'p1', old: ['go'], new: null }])).toBe(
      'Called off orders for the party',
    )
    expect(line([{ target: 'characters', key: 'p1', old: null, new: {} }])).toBe(
      'Character sheet of the party',
    )
    expect(line([{ target: 'abilities', key: 'c1', old: null, new: {} }])).toBe(
      'Abilities of the caravan',
    )
    expect(line([{ target: 'supplies', key: 'c1', at: 0, old: [], new: [1] }])).toBe(
      'Supplies of the caravan',
    )
  })

  it('tells items and merchants added, removed, edited or several', () => {
    expect(line([{ target: 'items', key: 'i1', at: 0, old: null, new: {} }])).toBe(
      'Added item rope',
    )
    expect(line([{ target: 'items', key: 'i9', at: 0, old: null, new: { name: 'a torch' } }])).toBe(
      'Added item a torch',
    )
    expect(line([{ target: 'items', key: 'i9', at: 0, old: {}, new: null }])).toBe(
      'Removed item an item',
    )
    expect(line([{ target: 'items', key: 'i1', field: 'quantity', old: 1, new: 2 }])).toBe(
      'Edited item rope',
    )
    expect(
      line([
        { target: 'items', key: 'i1', field: 'quantity', old: 1, new: 2 },
        { target: 'items', key: 'i2', field: 'quantity', old: 1, new: 2 },
      ]),
    ).toBe('2 items changed')
    expect(line([{ target: 'merchants', key: 'm1', at: 0, old: null, new: { name: 'Oda' } }])).toBe(
      'Added merchant Oda',
    )
    expect(line([{ target: 'merchants', key: 'm1', at: 0, old: {}, new: null }])).toBe(
      'Removed merchant a merchant',
    )
  })

  it('tells paint and fog by hex count', () => {
    const paint = (key: string, next: string | null) => ({
      target: 'terrainOverrides',
      key,
      old: null,
      new: next,
    })
    expect(line([paint('0,0', 'forest'), paint('0,1', 'forest')])).toBe('Painted 2 hexes forest')
    expect(line([paint('0,0', null)])).toBe('Cleared paint on 1 hex')
    expect(line([paint('0,0', 'forest'), paint('0,1', 'water')])).toBe('Painted 2 hexes')
    const fog = (key: string, next: string | null) => ({
      target: 'fogEdits',
      key,
      old: null,
      new: next,
    })
    expect(line([fog('0,0', 'revealed'), fog('0,1', 'revealed')])).toBe('Revealed 2 hexes')
    expect(line([fog('0,0', 'hidden')])).toBe('Hid 1 hex')
    expect(line([fog('0,0', null)])).toBe('Reset fog on 1 hex')
    expect(line([fog('0,0', 'hidden'), fog('0,1', 'revealed')])).toBe('Fog edited on 2 hexes')
  })

  it('tells roads and rivers, leaving out a zero part', () => {
    const road = (key: string, added: boolean) => ({
      target: 'roads',
      key,
      old: added ? null : true,
      new: added ? true : null,
    })
    expect(line([road('a', true), road('b', true), road('c', false)])).toBe(
      'Roads: 2 added, 1 removed',
    )
    expect(line([road('a', true)])).toBe('Roads: 1 added')
    expect(line([{ target: 'rivers', key: 'a', old: true, new: null }])).toBe('Rivers: 1 removed')
  })

  it('tells places on the map by their hex', () => {
    expect(line([{ target: 'locations', key: '2,-1', old: null, new: { name: 'Fort' } }])).toBe(
      'Added a location at 2, −1',
    )
    expect(line([{ target: 'events', key: '2,1', old: {}, new: null }])).toBe(
      'Removed an event at 2, 1',
    )
    expect(line([{ target: 'events', key: '2,1', old: { a: 1 }, new: { a: 2 } }])).toBe(
      'Edited an event at 2, 1',
    )
    expect(line([{ target: 'notes', key: '0,0', old: null, new: 'a well' }])).toBe('Note at 0, 0')
    expect(line([{ target: 'notes', key: '0,0', old: 'a well', new: null }])).toBe(
      'Removed the note at 0, 0',
    )
  })

  it('tells the rest of the settings', () => {
    expect(line([{ target: 'revealed', old: false, new: true }])).toBe('Lifted the fog for players')
    expect(line([{ target: 'revealed', old: true, new: false }])).toBe('Fog back on for players')
    expect(line([{ target: 'resources', key: 'r1', at: 0, old: null, new: {} }])).toBe(
      'Resources changed (1)',
    )
    expect(line([{ target: 'resourceChances', field: 'ore', old: 1, new: 2 }])).toBe(
      'Resource chances changed',
    )
    expect(line([{ target: 'resourceSpacing', old: 5, new: 6 }])).toBe('Resource spacing 5 to 6')
    expect(line([{ target: 'catalogOverrides', key: 'x', at: 0, old: null, new: {} }])).toBe(
      'Catalog prices changed',
    )
    expect(line([{ target: 'encounterOverrides', at: 0, old: [], new: [{}] }])).toBe(
      'Encounter tables changed',
    )
    expect(line([{ target: 'seats', at: 0, old: [], new: [{}] }])).toBe('Seats changed')
    expect(line([{ target: 'playerReachCapped', old: false, new: true }])).toBe(
      'Players plan one turn ahead',
    )
    expect(line([{ target: 'playerReachCapped', old: true, new: false }])).toBe(
      'Players may plan past one turn',
    )
    expect(line([{ target: 'frames', at: 0, old: [], new: 1 }])).toBe('Turn replay updated')
  })

  it('heads the line with the first target in priority order', () => {
    expect(
      line([
        { target: 'frames', at: 0, old: [], new: 1 },
        { target: 'notes', key: '0,0', old: null, new: 'a' },
        { target: 'turn', old: 3, new: 4 },
      ]),
    ).toBe('Turn passed to Dusk, day 1')
  })

  it('counts changes it has no line for', () => {
    expect(line([{ target: 'mystery', old: 1, new: 2 }])).toBe('1 change')
    expect(
      line([
        { target: 'mystery', old: 1, new: 2 },
        { target: 'other', old: 1, new: 2 },
      ]),
    ).toBe('2 changes')
  })

  it('marks undo and redo', () => {
    const note = [{ target: 'notes', key: '0,0', old: null, new: 'a' }]
    expect(line(note, { cause: 'undo' })).toBe('Undo: Note at 0, 0')
    expect(line(note, { cause: 'redo' })).toBe('Redo: Note at 0, 0')
  })

  describe('a rewind', () => {
    const note = at([{ target: 'notes', key: '0,0', old: null, new: 'a' }], { id: 't', turn: 4 })
    const find = (id: string) => (id === 't' ? note : undefined)
    const turn = [{ target: 'turn', old: 3, new: 4 }]

    it('says where it went back to, its own changes left out', () => {
      expect(summarize(at(turn, { cause: 'rewind', rewindTo: 't' }), names, find)).toBe(
        'Rewound to Dusk, day 1, after "Note at 0, 0"',
      )
      expect(summarize(at(turn, { cause: 'rewind', rewindTo: null }), names, find)).toBe(
        'Rewound to the start',
      )
    })

    it('leaves out a target line longer than 60 characters', () => {
      const edits = ['portrait', 'hidden', 'sight', 'name']
      const wordy = at(
        edits.map((field) => ({ target: 'entities', key: 'band', field, old: 1, new: 2 })),
        { id: 'w', turn: 4 },
      )
      const band: Names = (id) =>
        id === 'band' ? 'a very long name for a wandering band' : undefined
      expect(summarize(wordy, band)).toHaveLength(61)
      expect(summarize(at(turn, { cause: 'rewind', rewindTo: 'w' }), band, () => wordy)).toBe(
        'Rewound to Dusk, day 1',
      )
    })

    it('names a rewind to another rewind by its time alone, even in a loop', () => {
      const a = at(turn, { id: 'a', cause: 'rewind', rewindTo: 'b', turn: 4 })
      const b = at(turn, { id: 'b', cause: 'rewind', rewindTo: 'a', turn: 4 })
      const pair = (id: string) => ({ a, b })[id]
      expect(summarize(a, names, pair)).toBe('Rewound to Dusk, day 1')
      const self = { ...a, rewindTo: 'a' }
      expect(summarize(self, names, () => self)).toBe('Rewound to Dusk, day 1')
    })

    it('falls back when the target is unknown or not written down', () => {
      expect(summarize(at(turn, { cause: 'rewind', rewindTo: 'gone' }), names, find)).toBe(
        'Rewound the map',
      )
      expect(summarize(at(turn, { cause: 'rewind' }), names, find)).toBe('Rewound the map')
    })
  })
})

import { describe, expect, it } from 'vitest'
import { describeEdit, withEdits } from './entityEditText'
import type { EntityEdit } from './entityEdits'
import type { LoggedEncounter } from './log'

const edit = (over: Partial<EntityEdit>): EntityEdit => ({
  id: 'e',
  entityId: 'p',
  by: 'dm',
  cause: 'action',
  turn: 3,
  at: 1,
  kind: 'field',
  field: 'name',
  old: null,
  new: null,
  ...over,
})

describe('describeEdit', () => {
  it.each<[Partial<EntityEdit>, string, string]>([
    [
      { kind: 'ability', field: 'strength', old: 10, new: 15 },
      'strength 10 → 15',
      'dm changed strength from 10 to 15, turn 3',
    ],
    [
      { kind: 'purse', field: 'purse', old: 0, new: 50 },
      'gold 0 → 50 gp',
      'dm changed gold from 0 to 50, turn 3',
    ],
    [
      { kind: 'level', field: 'level', old: 1, new: 4 },
      'level 1 → 4',
      'dm changed level from 1 to 4, turn 3',
    ],
    [
      { field: 'name', old: 'the party', new: 'heroes' },
      'name the party → heroes',
      'dm renamed it from the party to heroes, turn 3',
    ],
    [
      { field: 'pacePerTurn', old: 1, new: 2 },
      'pace 1 → 2',
      'dm changed pace from 1 to 2 hexes a turn, turn 3',
    ],
    [
      { field: 'sight', old: 2, new: 3 },
      'sight 2 → 3',
      'dm changed sight from 2 to 3 hexes, turn 3',
    ],
    [
      { field: 'darkvision', old: false, new: true },
      'darkvision off → on',
      'dm turned darkvision on, turn 3',
    ],
    [
      { field: 'hidden', old: false, new: true },
      'hidden from players',
      'dm hid it from players, turn 3',
    ],
    [
      { field: 'hidden', old: true, new: false },
      'shown to players',
      'dm showed it to players, turn 3',
    ],
    [{ field: 'hostile', old: false, new: true }, 'marked hostile', 'dm marked it hostile, turn 3'],
    [
      { field: 'hostile', old: true, new: false },
      'no longer hostile',
      'dm marked it no longer hostile, turn 3',
    ],
    [
      { field: 'owner', old: 'dm', new: 'player' },
      'owner dm → players',
      'dm handed it to the players, turn 3',
    ],
    [
      { field: 'owner', old: 'player', new: 'dm' },
      'owner players → dm',
      'dm handed it to the dm, turn 3',
    ],
    [
      { field: 'portrait', old: null, new: 'knight' },
      'new portrait',
      'dm changed the portrait, turn 3',
    ],
    [
      { field: 'oddity', old: 1, new: null },
      'oddity 1 → —',
      'dm changed oddity from 1 to —, turn 3',
    ],
    [
      { kind: 'item', field: 'item', item: 'rope', old: null, new: 2 },
      'added rope ×2',
      'dm added 2 rope, turn 3',
    ],
    [
      { kind: 'item', field: 'item', item: 'rope', old: 2, new: null },
      'removed rope ×2',
      'dm removed 2 rope, turn 3',
    ],
    [
      { kind: 'item', field: 'quantity', item: 'rope', old: 2, new: 3 },
      'rope ×2 → ×3',
      'dm changed rope from 2 to 3, turn 3',
    ],
    [
      { kind: 'item', field: 'name', item: 'cord', old: 'rope', new: 'cord' },
      'renamed rope → cord',
      'dm renamed rope to cord, turn 3',
    ],
    [
      { kind: 'item', field: 'weight', item: 'rope', old: null, new: 2 },
      'rope weight — → 2',
      'dm changed the weight of rope from — to 2, turn 3',
    ],
    [
      { kind: 'item', field: 'notes', item: 'rope', old: 'a', new: 'b' },
      'rope notes edited',
      'dm edited the notes on rope, turn 3',
    ],
  ])('%j', (over, text, sentence) => {
    const out = describeEdit(edit(over), 'dm')
    expect(out.text).toBe(text)
    expect(out.sentence).toBe(sentence)
    expect(out.prefix).toBe('')
  })

  it('carries the two colours of a colour change', () => {
    const out = describeEdit(edit({ field: 'color', old: '#111111', new: '#eeeeee' }), 'Mira')
    expect(out).toMatchObject({
      text: 'colour',
      pips: ['#111111', '#eeeeee'],
      sentence: 'Mira changed the colour, turn 3',
    })
  })

  it('prefixes an undo and a redo, and says who undid what', () => {
    const base = { field: 'hostile', old: true, new: false } as const
    expect(describeEdit(edit({ ...base, cause: 'undo' }), 'dm')).toMatchObject({
      prefix: 'undo · ',
      sentence: 'dm undid: marked it no longer hostile, turn 3',
    })
    expect(describeEdit(edit({ ...base, cause: 'redo' }), 'you')).toMatchObject({
      prefix: 'redo · ',
      sentence: 'you redid: marked it no longer hostile, turn 3',
    })
  })
})

describe('withEdits', () => {
  const turnRow = (turn: number) => ({
    kind: 'turn' as const,
    row: { turn },
  })
  const met = (id: string, turn: number): { kind: 'encounter'; encounter: LoggedEncounter } => ({
    kind: 'encounter',
    encounter: { id, hex: '0,0', turn, title: id },
  })
  const names = (entries: ReturnType<typeof withEdits>): string[] =>
    entries.map((one) =>
      one.kind === 'turn'
        ? `row${one.row.turn}`
        : one.kind === 'edit'
          ? one.edit.id
          : one.encounter.id,
    )

  it('puts an edit after the encounters of its turn and before that turn row', () => {
    const entries = [turnRow(0), met('fox', 1), turnRow(1), turnRow(2)]
    const out = withEdits(entries, [
      edit({ id: 'a', turn: 1 }),
      edit({ id: 'b', turn: 1 }),
      edit({ id: 'c', turn: 2 }),
    ])
    expect(names(out)).toEqual(['row0', 'fox', 'a', 'b', 'row1', 'c', 'row2'])
  })

  it('leads with edits before the first row and trails with edits after the last', () => {
    const out = withEdits(
      [turnRow(2), turnRow(3)],
      [edit({ id: 'early', turn: 0 }), edit({ id: 'late', turn: 9 })],
    )
    expect(names(out)).toEqual(['early', 'row2', 'row3', 'late'])
  })

  it('is all edits when no turn was walked', () => {
    expect(names(withEdits([], [edit({ id: 'a' }), edit({ id: 'b' })]))).toEqual(['a', 'b'])
  })
})

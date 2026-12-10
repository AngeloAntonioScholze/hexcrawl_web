import type { EditValue, EntityEdit } from './entityEdits'
import type { LogEntry } from './log'

export type EditEntry<Row> = LogEntry<Row> | { kind: 'edit'; edit: EntityEdit }

/**
 * The log's entries with edits laid in where they happened: an edit made at
 * turn n stands after the encounters of turn n and before the row for turn n,
 * which is the turn then being spent. Edits before the first row lead, edits
 * after the last trail.
 */
export function withEdits<Row extends { turn: number }>(
  entries: readonly LogEntry<Row>[],
  edits: readonly EntityEdit[],
): EditEntry<Row>[] {
  const before: EntityEdit[][] = entries.map(() => [])
  const after: EntityEdit[] = []
  for (const edit of edits) {
    const at = entries.findIndex((entry) =>
      entry.kind === 'turn' ? entry.row.turn >= edit.turn : entry.encounter.turn > edit.turn,
    )
    if (at < 0) after.push(edit)
    else before[at].push(edit)
  }
  const merged: EditEntry<Row>[] = []
  entries.forEach((entry, at) => {
    for (const edit of before[at]) merged.push({ kind: 'edit', edit })
    merged.push(entry)
  })
  for (const edit of after) merged.push({ kind: 'edit', edit })
  return merged
}

export interface EditText {
  /** 'undo · ' or 'redo · ', or nothing. */
  prefix: string
  /** The change, as the row shows it. */
  text: string
  /** The colours either side of a colour change, drawn as pips after the text. */
  pips: [string, string] | null
  /** The full sentence, for assistive tech and the row's title. */
  sentence: string
}

const NONE = '—'

const shown = (value: EditValue): string => (value === null ? NONE : String(value))

const ownerWord = (value: EditValue): string => (value === 'player' ? 'players' : String(value))

const on = (value: EditValue): string => (value === true ? 'on' : 'off')

interface Words {
  text: string
  action: string
  pips?: [string, string]
}

function wordsOf(edit: EntityEdit): Words {
  const a = shown(edit.old)
  const b = shown(edit.new)
  const item = edit.item ?? ''
  const change = (name: string): Words => ({
    text: `${name} ${a} → ${b}`,
    action: `changed ${name} from ${a} to ${b}`,
  })

  switch (edit.kind) {
    case 'ability':
    case 'level':
      return change(edit.field)
    case 'purse':
      return {
        text: `gold ${a} → ${b} gp`,
        action: `changed gold from ${a} to ${b}`,
      }
    case 'item':
      if (edit.field === 'item') {
        return edit.old === null
          ? { text: `added ${item} ×${b}`, action: `added ${b} ${item}` }
          : { text: `removed ${item} ×${a}`, action: `removed ${a} ${item}` }
      }
      if (edit.field === 'quantity') {
        return { text: `${item} ×${a} → ×${b}`, action: `changed ${item} from ${a} to ${b}` }
      }
      if (edit.field === 'name') {
        return { text: `renamed ${a} → ${b}`, action: `renamed ${a} to ${b}` }
      }
      if (edit.field === 'weight') {
        return {
          text: `${item} weight ${a} → ${b}`,
          action: `changed the weight of ${item} from ${a} to ${b}`,
        }
      }
      if (edit.field === 'notes') {
        return { text: `${item} notes edited`, action: `edited the notes on ${item}` }
      }
      return change(edit.field)
    default:
  }

  switch (edit.field) {
    case 'name':
      return { text: `name ${a} → ${b}`, action: `renamed it from ${a} to ${b}` }
    case 'color':
      return {
        text: 'colour',
        action: 'changed the colour',
        pips: [String(edit.old), String(edit.new)],
      }
    case 'pacePerTurn':
      return {
        text: `pace ${a} → ${b}`,
        action: `changed pace from ${a} to ${b} hexes a turn`,
      }
    case 'sight':
      return { text: `sight ${a} → ${b}`, action: `changed sight from ${a} to ${b} hexes` }
    case 'darkvision':
      return {
        text: `darkvision ${on(edit.old)} → ${on(edit.new)}`,
        action: `turned darkvision ${on(edit.new)}`,
      }
    case 'hidden':
      return edit.new === true
        ? { text: 'hidden from players', action: 'hid it from players' }
        : { text: 'shown to players', action: 'showed it to players' }
    case 'hostile':
      return edit.new === true
        ? { text: 'marked hostile', action: 'marked it hostile' }
        : { text: 'no longer hostile', action: 'marked it no longer hostile' }
    case 'owner':
      return {
        text: `owner ${ownerWord(edit.old)} → ${ownerWord(edit.new)}`,
        action: `handed it to the ${ownerWord(edit.new)}`,
      }
    case 'portrait':
      return { text: 'new portrait', action: 'changed the portrait' }
    default:
      return change(edit.field)
  }
}

/** How one edit reads in the log: the row's words and the sentence behind them. */
export function describeEdit(edit: EntityEdit, who: string): EditText {
  const words = wordsOf(edit)
  const prefix = edit.cause === 'undo' ? 'undo · ' : edit.cause === 'redo' ? 'redo · ' : ''
  const lead =
    edit.cause === 'undo' ? `${who} undid: ` : edit.cause === 'redo' ? `${who} redid: ` : `${who} `
  return {
    prefix,
    text: words.text,
    pips: words.pips ?? null,
    sentence: `${lead}${words.action}, turn ${edit.turn}`,
  }
}

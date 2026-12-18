import { describe, expect, it } from 'vitest'
import type { JournalEntry } from '../stores/journal'
import { createJournalSync } from './mapSession'

const entry = (id: string): JournalEntry => ({
  id,
  who: { role: 'dm' },
  cause: 'action',
  turn: 0,
  at: 0,
  changes: [],
})

const ids = (entries: readonly JournalEntry[]): string[] => entries.map((one) => one.id)

describe('the journal tail a save sends', () => {
  it('is the whole journal before anything is confirmed', () => {
    const sync = createJournalSync()
    const tail = sync.tail([entry('a'), entry('b')])
    expect(tail.from).toBe(0)
    expect(ids(tail.entries)).toEqual(['a', 'b'])
  })

  it('is the last confirmed entry and what came after', () => {
    const sync = createJournalSync()
    sync.confirm(sync.tail([entry('a'), entry('b')]))
    const tail = sync.tail([entry('a'), entry('b'), entry('c')])
    expect(tail.from).toBe(1)
    expect(ids(tail.entries)).toEqual(['b', 'c'])
  })

  it('carries a replaced last entry', () => {
    const sync = createJournalSync()
    sync.confirm(sync.tail([entry('a'), entry('b')]))
    const tail = sync.tail([entry('a'), entry('b2')])
    expect(tail.from).toBe(1)
    expect(ids(tail.entries)).toEqual(['b2'])
  })

  it('tells the worker to drop a dropped last entry', () => {
    const sync = createJournalSync()
    sync.confirm(sync.tail([entry('a'), entry('b')]))
    const tail = sync.tail([entry('a')])
    expect(tail.from).toBe(1)
    expect(tail.entries).toEqual([])
  })

  it('never starts past the end when the journal was cut further back', () => {
    const sync = createJournalSync()
    sync.confirm(sync.tail([entry('a'), entry('b'), entry('c')]))
    const tail = sync.tail([entry('a')])
    expect(tail.from).toBe(1)
    expect(tail.entries).toEqual([])
  })

  it('goes back to the whole journal after a map switch or load', () => {
    const sync = createJournalSync()
    sync.confirm(sync.tail([entry('a'), entry('b')]))
    sync.reset()
    const tail = sync.tail([entry('x')])
    expect(tail.from).toBe(0)
    expect(ids(tail.entries)).toEqual(['x'])
  })

  it('resends from the last confirmed point when a save failed', () => {
    const sync = createJournalSync()
    sync.confirm(sync.tail([entry('a'), entry('b')]))
    const lost = sync.tail([entry('a'), entry('b'), entry('c')])
    expect(lost.from).toBe(1)
    const again = sync.tail([entry('a'), entry('b'), entry('c'), entry('d')])
    expect(again.from).toBe(1)
    expect(ids(again.entries)).toEqual(['b', 'c', 'd'])
  })

  it('resumes after the restored rows, so the first save after a load rewrites none', () => {
    const sync = createJournalSync()
    sync.reset(3)
    const tail = sync.tail([entry('a'), entry('b'), entry('c'), entry('d')])
    expect(tail.from).toBe(2)
    expect(ids(tail.entries)).toEqual(['c', 'd'])
  })
})

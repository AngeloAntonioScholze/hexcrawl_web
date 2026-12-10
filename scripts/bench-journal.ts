/**
 * What a save costs to post: structured clone of the whole journal (the old
 * save) against the tail the worker lacks (the delta). Entries are ~310 B each,
 * the size the journal tests measure. Run with `bun bench:journal`.
 */
import type { JournalEntry } from '../src/stores/journal'

const entry = (index: number): JournalEntry => ({
  id: `step-${index}`,
  who: { role: 'dm' },
  cause: 'action',
  turn: index,
  at: 1_700_000_000_000 + index,
  changes: [
    {
      target: 'entities',
      key: `e${index}`,
      field: 'hex',
      old: `${index},0`,
      new: `${index + 1},0`,
    },
    { target: 'turn', old: index, new: index + 1 },
    { target: 'notes', key: `n${index}`, field: 'text', old: 'a short note', new: 'a longer note' },
  ],
})

const timeMs = (work: () => void, runs: number): number => {
  work()
  const start = performance.now()
  for (let i = 0; i < runs; i += 1) work()
  return (performance.now() - start) / runs
}

console.log(`entry ${JSON.stringify(entry(1)).length} B`)
for (const count of [100, 1000, 5000, 20000]) {
  const journal = Array.from({ length: count }, (_, i) => entry(i))
  const delta = journal.slice(-2)
  const runs = count > 5000 ? 5 : 30
  const full = timeMs(() => structuredClone({ journal: [...journal] }), runs)
  const tail = timeMs(() => structuredClone({ journal: { from: count - 1, entries: delta } }), 2000)
  const kb = Math.round(JSON.stringify(journal).length / 1024)
  console.log(
    `${count} entries (${kb} KB): full ${full.toFixed(3)} ms, delta ${tail.toFixed(4)} ms`,
  )
}

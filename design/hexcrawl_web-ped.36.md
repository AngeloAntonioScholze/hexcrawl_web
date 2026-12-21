# hexcrawl_web-ped.36: entity edits in the adventure log

Status: spec, 2026-12-09. Data side (journal core projects-8y3.1, `src/encounters/entityEdits.ts`, `store.entityEditsFor`, `player.entityEditsFor`, projection `entityEdits`) is built in parallel in this worktree. This file covers only how the edits show.

Builds on: `design/hexcrawl_web-0zz.md` (PanelSection), `design/tokens.md`. Amends nothing else. No new panel, no new section: the rows join the existing `adventure log` section of `src/components/EntitySubPanel.vue`.

## Goal
For the DM, and for the player who owns the entity. Reading an entity's adventure log answers "what happened to this character, and who changed it": turns walked, encounters met, and every hand edit (stats, gold, level, inventory, other fields) in the turn it was made. The one action: **read**. Edit rows are records, not controls.

## Who sees edit rows
| viewer | entity | edit rows |
|---|---|---|
| DM (`dmView`) | any | all, from `store.entityEditsFor(id)` |
| player view (local or joined) | own entity (`owns`, i.e. `ownsTarget`) | all, from `player.entityEditsFor(id)` |
| player view | any other entity (e.g. the carrier they ride, ped.5) | none; turn and encounter rows unchanged |

- Gate: a new read-only `Action` `'entityEdits'` in `src/session/permissions.ts`, `PLAYER_RULES.entityEdits = ownsTarget`. It maps to no store function, so `HEX_MAP_RULES` is unchanged. The section asks `store.may('entityEdits', entity)`.
- Player view hides edit rows whose `turn` is past the projection's turn (a turn wound back past is a future the players have not walked, same rule as turn rows today).
- `clear the history` (DM) clears turn rows only; edit rows stay (the journal is not the journey).

## Where the rows go
One list, `ol.journey`, newest first, as today.
- Each `EntityEdit` becomes a log entry `{ kind: 'edit', edit }` next to the existing `'turn'` and `'encounter'` kinds (`LogEntry` in `src/encounters/log.ts`; extend `interleave` or add a sibling, implementer's call).
- Order, oldest first, then reversed for display: row `n` (turn n spent), then encounters with `turn === n + 1`, then edits with `turn === n + 1` in `at` order, then row `n + 1`. An edit's `turn` is the turn the crawl stood at, so it sits exactly where an encounter of that turn sits, after the encounters.
- Edits with `turn` before the first row lead the list (oldest end); edits after the last row trail it (newest end, i.e. top of the display).
- One `EntityEdit` = one row. A journal entry that changed three stats gives three rows, each with the same who and turn.

## Row anatomy (`li > div.edit`, not a button)
Same grid as the encounter row: `grid-template-columns: 1.75rem minmax(0, 1fr) auto; gap: 0.4rem; padding: 0.1rem 0.25rem;` font as `.journey` rows (0.78rem, tabular nums).

| column | content | style |
|---|---|---|
| 1 | `✎` (U+270E) | `var(--ink-dim)`, `aria-hidden="true"`, centred |
| 2 | change text (table below), one line, ellipsis | `var(--ink)`; the cause prefix in `var(--ink-dim)` |
| 3 | `{who} · t{turn}` | `var(--ink-dim)`, `max-width: 7rem`, ellipsis |

- No hover background, no cursor change, not focusable: it is text.
- `ahead` (DM only: `edit.turn > store.turn`, after a rewind): row ink `var(--ink-dim)`, like turn rows.
- No `here` state.
- Full sentence for assistive tech and hover: the row's visible spans are `aria-hidden="true"`; a sibling `span.sr-only` (existing utility in `src/style.css`) holds the sentence; the same sentence is the row's `title`.

### Who
| `edit.by` | DM view | owner's player view |
|---|---|---|
| `dm` | `dm` | `dm` |
| `player` | seat name `store.playerOf(entityId)`, else `player` | `you` |

The journal keeps role only (no seat names in the projection). One character per seat (ped.6 decision 2026-11-17) makes the seat at the entity the player who edited it.

### Change text (English, lowercase house style; names and item names keep their own case)
`{a}` = old, `{b}` = new; `null` shows as `—`.

| kind / field | row text | sentence (sr-only, title) |
|---|---|---|
| ability (`strength` ... `charisma`) | `strength {a} → {b}` | `{who} changed strength from {a} to {b}, turn {t}` |
| purse | `gold {a} → {b} gp` | `{who} changed gold from {a} to {b}, turn {t}` |
| level | `level {a} → {b}` | `{who} changed level from {a} to {b}, turn {t}` |
| field `name` | `name {a} → {b}` | `{who} renamed it from {a} to {b}, turn {t}` |
| field `color` | `colour` + pip(a) `→` pip(b) | `{who} changed the colour, turn {t}` |
| field `pacePerTurn` | `pace {a} → {b}` | `{who} changed pace from {a} to {b} hexes a turn, turn {t}` |
| field `sight` | `sight {a} → {b}` | `{who} changed sight from {a} to {b} hexes, turn {t}` |
| field `darkvision` | `darkvision off → on` / `on → off` | `{who} turned darkvision on` / `off`, `, turn {t}` |
| field `hidden` | `hidden from players` / `shown to players` | `{who} hid it from players` / `showed it to players`, `, turn {t}` |
| field `hostile` | `marked hostile` / `no longer hostile` | same words, `{who} ...`, `, turn {t}` |
| field `owner` | `owner dm → players` / `owner players → dm` | `{who} handed it to the players` / `to the dm`, `, turn {t}` |
| field `portrait` | `new portrait` | `{who} changed the portrait, turn {t}` |
| item, `field: 'item'`, old null | `added {item} ×{b}` | `{who} added {b} {item}, turn {t}` |
| item, `field: 'item'`, new null | `removed {item} ×{a}` | `{who} removed {a} {item}, turn {t}` |
| item `quantity` | `{item} ×{a} → ×{b}` | `{who} changed {item} from {a} to {b}, turn {t}` |
| item `name` | `renamed {a} → {b}` | `{who} renamed {a} to {b}, turn {t}` |
| item `weight` | `{item} weight {a} → {b}` | `{who} changed the weight of {item} from {a} to {b}, turn {t}` |
| item `notes` | `{item} notes edited` | `{who} edited the notes on {item}, turn {t}` |
| any other field | `{field} {a} → {b}` | `{who} changed {field} from {a} to {b}, turn {t}` |

- A transfer between entities arrives as a `removed` row in the giver's log and an `added` row in the taker's (data side splits it). No partner name: a player may not see the other entity (ped.5).
- Colour pips: `0.55rem` circles, `border-radius: 50%`, `box-shadow: 0 0 0 1px var(--line-strong)` so a dark colour still reads on the tray, `vertical-align: -0.05rem`.
- Cause: `edit.cause === 'undo'` prefixes `undo · `, `'redo'` prefixes `redo · ` (dim) to the row text; the sentence starts `{who} undid:` / `{who} redid:` followed by the action sentence without its `{who}`.
- Ability names are full lowercase words, not the card's `STR` abbreviations.

## How many
- `ENTRIES_SHOWN = 60` replaces `TURNS_SHOWN = 40`; it caps the merged list (turns, encounters, edits) at its newest 60 entries.
- Below the list, unchanged copy: `and {n} earlier`, `n` = entries left out.
- The list keeps `max-height: 11rem` and scrolls.

## Section rules
- The section renders when the merged list is not empty (today: when `adventureLog.length`). An entity with edits but no turn walked shows the section with `hexes walked 0` and its edit rows.
- Meta stays `{km} km` (walking only).
- No section at all when there are no turns, encounters or visible edits: that is the empty state. No empty copy.
- Fold key unchanged (`{group}.log`, `l{level}` scope).

## Sizes
At 360 the column body is about 296px: column 2 gets about 150px, so long item names ellipsize; the title and sr-only sentence carry the full text. No horizontal scroll at 360, 768, 1280.

## Tokens
None new. `--ink`, `--ink-dim`, `--line-strong` (pip ring).

## Accessibility
- Contrast: `--ink-dim` on the section tray (`--surface`) 5.8:1, `--ink` 14:1 or more. Pip ring `--line-strong` on `--surface` 3.5:1 (non-text 3:1). Colour is never the only cue: the sentence says the colour changed.
- `ol.journey` gets `tabindex="0"`, `aria-label="adventure log, newest first"` and the `:focus-visible` ring (`2px solid var(--accent)`, `outline-offset: -2px`) so the scroll box is reachable by keyboard when no row inside is focusable (players, edit rows). DM Tab order: section toggle, the list, the turn buttons inside it, `clear the history`.
- Screen readers read each edit row as its sentence once (visible spans hidden).
- Reduced motion: no motion added. No images.

## Tests (component, happy-dom)
- DM view: an entity with one turn row, one encounter and two edits renders them in the order above, newest first; `who` reads the seat name.
- Owner player view: rows read `you`; another entity in the player view shows no edit rows.
- Undo edit row shows `undo · ` prefix; `ahead` class on an edit past `store.turn`.
- Item add, remove, quantity rows match the copy table.
- Cap: 61 entries render 60 rows and `and 1 earlier`.
- `permissions.test.ts`: `allowed(DM, 'entityEdits')` true; player owning the target true; player not owning it false; no target false.

## UI review checklist
At 360, 768, 1280 (DM column; owner check in the local player view once ped.6 lands, store-level until then):
- Edit a stat, gold, level, add/remove/change an item, rename, hide: one row each, right text, `dm · t{n}`, placed above the last turn row.
- Rewind past an edit: row dims.
- A player-owned entity edited in local player view: DM sees the seat name (or `player`), player view sees `you`.
- Long item name ellipsizes at 360; no horizontal scroll.
- Keyboard: Tab reaches the list; arrow keys scroll it.

## Assets
None.

## Open questions (proposed defaults in brackets)
1. Seat changes (`played by`, the `seats` slot) as edit rows? [no: data side follows entity fields only; add later if wanted]
2. Entity added or removed as a row (`placed on the map`)? [no]

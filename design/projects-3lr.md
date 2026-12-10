# projects-3lr: reveal-route toggle on DM-owned npcs

Status: spec, 2026-12-10. Epic hexcrawl_web-tdj (Character cards). User decision projects-i0t.6 (2026-12-09). Extends `design/hexcrawl_web-tdj.27.md` (the DM controls block); every value not named here is inherited from that spec.

## Goal
For the DM, in an npc's sub-panel. DM-owned npc routes are kept from players (`playersSeeRoutesOf` in `src/session/projection.ts`). The one action: **let the players see where this npc is heading**, e.g. a guide they follow or a rival racing them, without handing the npc over.

## Store contract (built in parallel by the implementer; names are theirs)
Assumed here as `Entity.revealRoute: boolean` (default `false`, migration default `false`) and `setEntityRevealRoute(id, b)`. If the implementer picks other names, theirs win; behaviour must match:
| action | gate | effect | undo |
|---|---|---|---|
| `setEntityRevealRoute(id, b)` | `may('entitySettings', e)` | `revealRoute: b`; refused unless `kind === 'npc'` and `owner === 'dm'` | yes, `history.track` like `setEntityHidden` |
| `setEntityOwner` / `assignEntity` | as today | **leave `revealRoute` alone** (see open question 1) | as today |
| projection | n/a | `playersSeeRoutesOf = owner === 'player' \|\| (kind === 'npc' && revealRoute)`; hidden entities still not sent; `at` clipping unchanged | n/a |

## Component change: `src/components/EntityDmControls.vue`
One new row, **the last row of the block, right after the hostile row and its hint**. No new component, no new styles: it reuses `.row`, `.row.off`, `.hint`, the checkbox rule and the focus ring already in the file.

### When rendered
- DM view only: inherited, the whole block is behind `v-if="store.may('assignEntity')"` in `EntitySubPanel.vue`. Players never get the control.
- `entity.kind === 'npc'` only: `v-if` on the row and its hint. Party, caravan and ship show no row (no gap, no placeholder).
- Owner `player`: the row **stays rendered, disabled**, same pattern as hidden and hostile (tdj.27), so the block does not change shape when the DM flips the owner select and the reason is stated in place.

### Row
```
 hostile                         [ ]
 players see it as a foe
 reveal route                    [x]
 players see where it's heading
```
`<label class="row" :class="{ off: entity.owner === 'player' }">` with `<span>reveal route</span>` and
`<input type="checkbox" :checked="routeShown" :disabled="entity.owner === 'player'" aria-label="players see its route" :aria-describedby="`dm-${entity.id}-route-hint`">`;
`@change` → `setEntityRevealRoute(id, checked)`.
- `routeShown` = `entity.owner === 'player' || entity.revealRoute`. A player-owned npc's route already reaches players, so the disabled box reads **checked**: it states what players get, not the stored flag.

### Hint (exactly one, always shown under the row)
`<p :id="`dm-${entity.id}-route-hint`" class="hint">`, first matching line wins:
| condition | copy |
|---|---|
| owner `player` (disabled) | `players always see their own routes` |
| owner `dm`, `hidden` | `it's hidden, so players see nothing of it yet` |
| owner `dm`, box on | `players see where it's heading` |
| owner `dm`, box off | `only you see where it's heading` |

The hidden case keeps the box **enabled**: the DM may preset the reveal before showing the npc; the hint says why nothing reaches players now.

### States
| state | reveal-route checkbox |
|---|---|
| default | native, `accent-color: var(--accent, #7aa2c8)` |
| hover | native; row `cursor: pointer` (inherited `.row`) |
| focus-visible | `outline: 2px solid var(--accent, #7aa2c8); outline-offset: 1px` (inherited) |
| active | native |
| disabled | owner = player: checked, `disabled`, row `.off` (`cursor: default`), checkbox `cursor: not-allowed`, hint `players always see their own routes` |
| loading, empty, error | none: synchronous store data, DM view only |

Same at every breakpoint (360, 768, 1280+): the row inherits `min-height: var(--control-h, 2.5rem)`; the whole label is the hit area.

## Copy (English only, lowercase, as tdj.27)
- Row label: `reveal route`.
- Accessible name: `players see its route`.
- Hints: `players see where it's heading` (on); `only you see where it's heading` (off); `it's hidden, so players see nothing of it yet` (dm, hidden); `players always see their own routes` (owner player).

## Accessibility
- Contrast: existing pairs only (`tokens.md`): `--ink-dim` label and hint on `--surface-raised` 5.2:1; `--accent` focus ring 6.1:1.
- Role: native `checkbox` inside a visible `label`; accessible name via `aria-label`; state via native `checked`; reason and effect via `aria-describedby` to the hint in every state, so a screen reader hears why it is disabled.
- Tab order: darkvision, owner select, hidden, hostile, **reveal route**. Player-owned: all three checkboxes disabled and skipped, Tab goes from the owner select to whatever follows the block. Space toggles.
- Ids unique per entity (`dm-{id}-route-hint`).
- Reduced motion: nothing animates. No images.

## Tests (add to `src/components/EntityDmControls.test.ts`)
1. Npc, owner dm: row renders unchecked with `only you see where it's heading`; toggling sets `revealRoute` and the hint becomes `players see where it's heading`.
2. Party, caravan, ship: no `reveal route` row.
3. Npc, owner player: checkbox checked and disabled, hint `players always see their own routes`.
4. Npc, owner dm, hidden: checkbox enabled, hint `it's hidden, so players see nothing of it yet`.
5. Two npcs mounted: no duplicate `id` attributes.
Projection on/off, migration default and map round-trip are the implementer's tests, not this component's.

## UI review checklist
Level-1 sub-panel at 1280x800, stacked at 768 and 360, DM view:
- Npc dm-owned: row is last in the block, under hostile's hint, aligned with the rows above; hint flips with the box.
- Turn it on, switch to player view (debug toggle): the npc's route arrows and stops show; off: they don't. A hidden npc stays off the map either way.
- Owner select to `player`: box checked and disabled with its hint; Tab skips it.
- Party, caravan, ship: no row.

## Assets
None.

## Open questions
1. Should handing an npc to a player clear `revealRoute`? Default: **no**, the flag is kept and returns when the owner goes back to `dm`; the UI shows checked+disabled while player-owned regardless.
2. Npc only, or all dm-owned kinds (a caravan or ship the players follow)? Default: **npc only**, per the bead; widening is a one-line `v-if` and projection change later.

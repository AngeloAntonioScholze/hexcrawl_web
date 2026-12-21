// @vitest-environment happy-dom
import { Color3 } from '@babylonjs/core/Maths/math.color'
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it } from 'vitest'
import { nextTick } from 'vue'
import { useSubPanels } from '../composables/useSubPanels'
import type { Entity, EntityKind } from '../entities/entity'
import { hexKey, range, type HexKey } from '../hex/coords'
import { useHexMapStore } from '../stores/hexMap'
import type { TerrainTile } from '../terrain/terrain'
import CaravanPanel from './CaravanPanel.vue'
import CharacterCard from './CharacterCard.vue'
import EntitySubPanel from './EntitySubPanel.vue'

const panels = useSubPanels()

const flatField = (radius: number): Map<HexKey, TerrainTile> =>
  new Map(
    range({ q: 0, r: 0 }, radius).map((hex) => [
      hexKey(hex),
      { hex, terrain: 'grass', height: 1, level: 1, elevation: 1.5, color: new Color3(0, 0, 0) },
    ]),
  )

/** The party walks two hexes onto the caravan and rides in it. */
const boarded = () => {
  const store = useHexMapStore()
  store.setTiles(flatField(6))
  const party = store.entities[0]
  const caravan = store.addEntity('Saltwind', 'caravan')!
  store.selectEntity(caravan.id)
  store.select({ q: 0, r: 0 })
  store.selectEntity(party.id)
  store.select({ q: 2, r: 0 })
  store.select({ q: 0, r: 0 })
  store.advanceTurn()
  store.advanceTurn()
  return { store, party, caravan }
}

const mountPanel = (entity: Entity, level: 1 | 2 = 1) =>
  mount(EntitySubPanel, {
    props: { entity, level, parentName: 'entities', parentInView: true },
    attachTo: document.body,
  })

const sections = (wrapper: ReturnType<typeof mountPanel>): string[] =>
  wrapper.findAll('section.psec').map((one) => one.find('.psec-name').text())

const added = (kind: EntityKind, name: string): Entity => {
  const store = useHexMapStore()
  return store.addEntity(name, kind)!
}

beforeEach(() => {
  setActivePinia(createPinia())
  panels.clear()
  document.body.innerHTML = ''
})

describe('EntitySubPanel', () => {
  it('shows a party its details, inventory and log', () => {
    const { store, party } = boarded()
    const wrapper = mountPanel(store.entities.find((one) => one.id === party.id)!)
    expect(sections(wrapper)).toEqual(['details', 'inventory', 'adventure log'])
    expect(wrapper.find('#sec-l1-person-details').exists()).toBe(true)
    expect(wrapper.find('#sec-l1-person-log').exists()).toBe(true)
    expect(wrapper.find('.psec-meta').text()).toBe('party')
  })

  it('gives an npc no inventory', () => {
    useHexMapStore()
    const wrapper = mountPanel(added('npc', 'Old Ferris'))
    expect(sections(wrapper)).toEqual(['details'])
    expect(wrapper.find('#sec-l1-person-details').exists()).toBe(true)
  })

  it('gives a ship its inventory and riders, and no supplies or merchants', () => {
    useHexMapStore()
    const wrapper = mountPanel(added('ship', 'Gull'))
    expect(sections(wrapper)).toEqual(['details', 'inventory', 'riders'])
    expect(wrapper.find('#sec-l1-ship-riders').text()).toContain('nobody aboard')
  })

  it('gives a moved npc and a moved ship their adventure log', () => {
    const store = useHexMapStore()
    const field = flatField(6)
    for (const [key, tile] of field) {
      if (tile.hex.q >= 3) field.set(key, { ...tile, terrain: 'water', height: -0.5 })
    }
    store.setTiles(field)
    const npc = added('npc', 'Old Ferris')
    const ship = added('ship', 'Gull')
    store.selectEntity(npc.id)
    store.select({ q: 0, r: 1 })
    store.select({ q: -2, r: 1 })
    store.selectEntity(ship.id)
    store.select({ q: 4, r: 0 })
    store.select({ q: 6, r: -1 })
    store.advanceTurn()
    store.advanceTurn()
    const current = (id: string) => store.entities.find((one) => one.id === id)!

    expect(store.hexesWalkedFor(npc.id)).toBeGreaterThan(0)
    expect(store.hexesWalkedFor(ship.id)).toBeGreaterThan(0)
    const person = mountPanel(current(npc.id))
    expect(sections(person)).toEqual(['details', 'adventure log'])
    expect(person.find('#sec-l1-person-log').exists()).toBe(true)
    person.unmount()
    const sailed = mountPanel(current(ship.id))
    expect(sections(sailed)).toEqual(['details', 'inventory', 'riders', 'adventure log'])
    expect(sailed.find('#sec-l1-ship-log').exists()).toBe(true)
  })

  it('gives the DM a caravan its whole sheet', () => {
    const { store, caravan } = boarded()
    const wrapper = mountPanel(store.entities.find((one) => one.id === caravan.id)!)
    expect(sections(wrapper)).toEqual([
      'details',
      'supplies',
      'inventory',
      'riders',
      'merchants',
      'adventure log',
    ])
    expect(wrapper.find('#sec-l1-caravan-details').exists()).toBe(true)
    expect(wrapper.find('#sec-l1-caravan-riders').exists()).toBe(true)
    const slot = wrapper.find('[data-testid="card-slot"]')
    expect(slot.element.children).toHaveLength(1)
    expect(slot.find('.character-card h3.name').text()).toBe('Saltwind')
    expect(wrapper.find('section.psec').find('.psec-meta').text()).toBe('caravan')
  })

  it('puts exactly one card, its own, first in the card slot of each kind, at either level', () => {
    const { store, party, caravan } = boarded()
    const npc = added('npc', 'Old Ferris')
    const ship = added('ship', 'Gull')
    const current = (id: string) => store.entities.find((one) => one.id === id)!
    for (const [id, level] of [
      [party.id, 2],
      [npc.id, 1],
      [caravan.id, 1],
      [ship.id, 1],
    ] as const) {
      const wrapper = mountPanel(current(id), level)
      const body = wrapper.find('[data-testid="card-slot"]')
      const cards = wrapper.findAll('.character-card')
      expect(cards).toHaveLength(1)
      expect(body.element.firstElementChild).toBe(cards[0]!.element)
      expect(cards[0]!.find('h3.name').text()).toBe(current(id).name)
      expect(body.element.children).toHaveLength(1)
      wrapper.unmount()
    }
  })

  it('leaves the dock without a card while a caravan is open beside it', () => {
    const { store, caravan } = boarded()
    store.selectEntity(caravan.id)
    store.setPanelOpen('caravan', true)
    panels.open({ kind: 'entity', id: caravan.id }, 0)
    expect(mount(CaravanPanel).find('.character-card').exists()).toBe(false)
    const column = mountPanel(store.entities.find((one) => one.id === caravan.id)!)
    expect(column.findAll('.character-card')).toHaveLength(1)
  })

  it('picks the bust from the card itself', () => {
    const { store, caravan } = boarded()
    const wrapper = mountPanel(store.entities.find((one) => one.id === caravan.id)!)
    const card = wrapper.findComponent(CharacterCard)
    expect(card.props('pickable')).toBe(true)
    card.vm.$emit('bust', 'knight')
    expect(store.entities.find((one) => one.id === caravan.id)?.portrait).toBe('knight')
  })

  it('opens a rider at level 2 and selects it, the carrier staying open', async () => {
    const { store, party, caravan } = boarded()
    store.selectEntity(caravan.id)
    panels.open({ kind: 'entity', id: caravan.id }, 0)
    const wrapper = mountPanel(store.entities.find((one) => one.id === caravan.id)!)
    const rider = wrapper.find('.riders button')
    expect(rider.text()).toContain(party.name)
    expect(rider.text()).toContain('›')

    await rider.trigger('click')
    await nextTick()
    expect(store.selectedId).toBe(party.id)
    expect(panels.stack.value).toEqual([
      { kind: 'entity', id: caravan.id },
      { kind: 'entity', id: party.id },
    ])
    expect(wrapper.find('.riders button').attributes('aria-current')).toBe('true')
  })

  it('re-keys the card when the open entity changes, dropping a tally draft', async () => {
    const store = useHexMapStore()
    const first = store.addEntity('Saltwind', 'caravan')!
    const second = store.addEntity('Gullwing', 'caravan')!
    store.setSupply(second.id, 'gold', 40)
    const wrapper = mountPanel(first)
    const gold = () => wrapper.find('input[aria-label="caravan gold, in coins"]')
    await gold().setValue('999')
    expect((gold().element as HTMLInputElement).value).toBe('999')

    await wrapper.setProps({ entity: second })
    expect(wrapper.find('.character-card h3.name').text()).toBe('Gullwing')
    expect((gold().element as HTMLInputElement).value).toBe('40')
    expect(wrapper.findAll('.character-card')).toHaveLength(1)
  })

  it('edits the open entity, not the selected one', async () => {
    const { store, party, caravan } = boarded()
    store.selectEntity(party.id)
    const wrapper = mountPanel(store.entities.find((one) => one.id === caravan.id)!)
    const pace = wrapper.find('input[aria-label="pace"]')
    ;(pace.element as HTMLInputElement).value = '2.5'
    await pace.trigger('input')
    const name = wrapper.find('input[aria-label="the entity\'s name"]')
    ;(name.element as HTMLInputElement).value = 'Dustwind'
    await name.trigger('change')

    const after = (id: string) => store.entities.find((one) => one.id === id)!
    expect(after(caravan.id).pacePerTurn).toBe(2.5)
    expect(after(caravan.id).name).toBe('Dustwind')
    expect(after(party.id).name).toBe(party.name)
  })

  it('logs the open entity, whoever is selected', () => {
    const { store, party, caravan } = boarded()
    store.selectEntity(caravan.id)
    const wrapper = mountPanel(store.entities.find((one) => one.id === party.id)!)
    const walked = store.hexesWalkedFor(party.id)
    expect(walked).toBeGreaterThan(0)
    expect(wrapper.find('#sec-l1-person-log .row .value').text()).toBe(String(walked))
    expect(wrapper.findAll('.journey li')).toHaveLength(store.adventureLogFor(party.id).length)
  })

  it('gives the dm the owner, hidden and hostile controls in details, and players none', async () => {
    const store = useHexMapStore()
    const npc = added('npc', 'Hob')
    const wrapper = mountPanel(npc)
    expect(wrapper.find('#sec-l1-person-details .dm-controls').exists()).toBe(true)
    store.dmView = false
    await nextTick()
    expect(wrapper.find('.dm-controls').exists()).toBe(false)
  })

  it('shows the DM caravan compact merchant rows, a click opening level 2', async () => {
    const { store, caravan } = boarded()
    const merchant = store.addMerchant(caravan.id, 'smith', 'Brann', 3)!
    panels.clear()
    panels.open({ kind: 'entity', id: caravan.id }, 0)
    const wrapper = mountPanel(store.entities.find((one) => one.id === caravan.id)!)
    const row = wrapper.get('button.merchant')
    expect(row.text()).toContain('lv 3')
    expect(wrapper.find('.stepper').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('nothing offered yet')
    await row.trigger('click')
    expect(panels.stack.value).toEqual([
      { kind: 'entity', id: caravan.id },
      { kind: 'merchant', id: merchant.id },
    ])
  })

  describe('hand edits in the adventure log', () => {
    const rows = (wrapper: ReturnType<typeof mountPanel>): string[] =>
      wrapper.findAll('.journey li').map((one) => one.text().replace(/\s+/g, ' '))

    const seated = () => {
      const { store, party } = boarded()
      store.assignEntity(party.id, 'Mira')
      return { store, party }
    }

    const current = (id: string) => useHexMapStore().entities.find((one) => one.id === id)!

    it('lays edits among turns and encounters, newest first, the seat named for the DM', () => {
      const { store, party } = seated()
      store.setPurse(party.id, 50)
      store.actAs(store.playerViewer('Mira'), () => store.setLevel(party.id, 4))
      const wrapper = mountPanel(current(party.id))

      const list = rows(wrapper)
      expect(list[0]).toContain('level 1 → 4')
      expect(list[0]).toContain(`Mira · t${store.turn}`)
      expect(list[1]).toContain('gold 0 → 50 gp')
      expect(list[1]).toContain(`dm · t${store.turn}`)
      expect(list[1]).toContain('✎')
      const turnAt = list.findIndex((one) => one.includes('hex') && !one.includes('✎'))
      expect(turnAt).toBeGreaterThan(1)
    })

    it('gives each edit row one sentence for assistive tech, and hides the visible spans', () => {
      const { store, party } = seated()
      store.setPurse(party.id, 50)
      const wrapper = mountPanel(current(party.id))
      const row = wrapper.get('.journey .edit')
      expect(row.attributes('title')).toBe('dm changed gold from 0 to 50, turn 2')
      expect(row.get('.sr-only').text()).toBe('dm changed gold from 0 to 50, turn 2')
      expect(row.findAll('[aria-hidden="true"]').length).toBeGreaterThan(1)
      expect(wrapper.get('ol.journey').attributes('tabindex')).toBe('0')
      expect(wrapper.get('ol.journey').attributes('aria-label')).toBe('adventure log, newest first')
    })

    it('reads "you" to the owner in the players\' view, and shows nothing for another entity', async () => {
      const { store, party } = seated()
      const caravan = store.entities.find((one) => one.kind === 'caravan')!
      store.actAs(store.playerViewer('Mira'), () => store.setPurse(party.id, 50))
      store.setEntityHostile(caravan.id, true)
      store.dmView = false
      const own = mountPanel(current(party.id))
      await nextTick()
      expect(own.get('.journey .edit').text()).toContain(`you · t${store.turn}`)

      const other = mountPanel(current(caravan.id))
      expect(other.find('.journey .edit').exists()).toBe(false)
    })

    it('marks an undone edit and dims one the crawl was wound back from', () => {
      const { store, party } = seated()
      store.advanceTurn()
      store.setPurse(party.id, 50)
      store.undo()
      store.rewindTurn()
      const wrapper = mountPanel(current(party.id))
      const edits = wrapper.findAll('.journey .edit')
      expect(edits[0].text()).toContain('undo · ')
      expect(edits[0].text()).toContain('gold 50 → 0 gp')
      expect(edits.every((one) => one.classes('ahead'))).toBe(true)
    })

    it('reads item edits as added, quantity and removed', () => {
      const { store, party } = seated()
      const rope = store.addItem(party.id, { name: 'rope', quantity: 2 })!
      store.advanceTurn()
      store.editItem(rope.id, { quantity: 3 })
      store.advanceTurn()
      store.removeItem(rope.id)
      const list = rows(mountPanel(current(party.id)))
      expect(list.some((one) => one.includes('added rope ×2'))).toBe(true)
      expect(list.some((one) => one.includes('rope ×2 → ×3'))).toBe(true)
      expect(list.some((one) => one.includes('removed rope ×3'))).toBe(true)
    })

    it('shows the section for an entity with edits and no turn walked', () => {
      const store = useHexMapStore()
      const npc = added('npc', 'Hob')
      store.renameEntity(npc.id, 'Hobb')
      const wrapper = mountPanel(current(npc.id))
      expect(sections(wrapper)).toContain('adventure log')
      expect(wrapper.get('#sec-l1-person-log .row .value').text()).toBe('0')
      expect(rows(wrapper)).toHaveLength(1)
    })

    it('shows the newest 60 entries and counts the rest', () => {
      const store = useHexMapStore()
      const npc = added('npc', 'Hob')
      for (let at = 0; at < 61; at++) {
        store.setPace(npc.id, at % 2 === 0 ? 2 : 3)
        store.advanceTurn()
      }
      const wrapper = mountPanel(current(npc.id))
      expect(wrapper.findAll('.journey li')).toHaveLength(60)
      const total = store.adventureLogFor(npc.id).length + store.entityEditsFor(npc.id).length
      expect(wrapper.text()).toContain(`and ${total - 60} earlier`)
    })
  })
})

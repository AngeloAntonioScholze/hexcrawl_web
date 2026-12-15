// @vitest-environment happy-dom
import { Color3 } from '@babylonjs/core/Maths/math.color'
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it } from 'vitest'
import { h } from 'vue'
import { useSubPanels } from '../composables/useSubPanels'
import { hexKey, range, type HexKey } from '../hex/coords'
import { useHexMapStore } from '../stores/hexMap'
import type { TerrainTile } from '../terrain/terrain'
import RoadOptions from './RoadOptions.vue'
import SubPanelFrame from './SubPanelFrame.vue'

const flatField = (radius: number): Map<HexKey, TerrainTile> =>
  new Map(
    range({ q: 0, r: 0 }, radius).map((hex) => [
      hexKey(hex),
      { hex, terrain: 'grass', height: 1, level: 1, elevation: 1.5, color: new Color3(0, 0, 0) },
    ]),
  )

const escape = (prevented: boolean): void => {
  const event = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true })
  if (prevented) event.preventDefault()
  window.dispatchEvent(event)
}

const drawing = () => {
  const store = useHexMapStore()
  store.setTiles(flatField(3))
  store.setDmTool('road')
  store.click({ q: 0, r: 0 })
  return store
}

describe('RoadOptions Escape', () => {
  beforeEach(() => setActivePinia(createPinia()))

  it('finishes the road on a plain Escape', () => {
    const store = drawing()
    const wrapper = mount(RoadOptions)
    expect(store.roadTail).toBe('0,0')
    escape(false)
    expect(store.roadTail).toBeNull()
    wrapper.unmount()
  })

  it('leaves the road alone when something else already handled the Escape', () => {
    const store = drawing()
    const wrapper = mount(RoadOptions)
    escape(true)
    expect(store.roadTail).toBe('0,0')
    wrapper.unmount()
  })

  it('closes a sub-panel column on Escape inside it without finishing the road', () => {
    const store = drawing()
    const panels = useSubPanels()
    panels.clear()
    panels.open({ kind: 'entity', id: 'a' }, 0)
    const road = mount(RoadOptions)
    const frame = mount(SubPanelFrame, {
      props: { level: 1, name: 'Saltwind', parentName: 'entities', parentInView: true },
      slots: { default: () => h('input', { class: 'field' }) },
      attachTo: document.body,
    })
    frame
      .find('.field')
      .element.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
      )
    expect(panels.stack.value).toEqual([])
    expect(store.roadTail).toBe('0,0')
    frame.unmount()
    road.unmount()
  })
})

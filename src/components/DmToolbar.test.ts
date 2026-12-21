// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import { capture } from '../analytics/analytics'
import { useHexMapStore } from '../stores/hexMap'
import DmToolbar from './DmToolbar.vue'
import MapHistory from './MapHistory.vue'

vi.mock('../analytics/analytics', () => ({ capture: vi.fn() }))

const toolButton = (wrapper: ReturnType<typeof mount>, label: string) =>
  wrapper.findAll('.tools button').find((one) => one.text() === label)!

beforeEach(() => {
  setActivePinia(createPinia())
  vi.mocked(capture).mockClear()
})

describe('DmToolbar history button', () => {
  const historyButton = (wrapper: ReturnType<typeof mount>) =>
    wrapper.findAll('.tools button').find((one) => one.text() === 'History')

  it('sits after a divider as an action, not a tool', () => {
    const wrapper = mount(DmToolbar)
    const button = historyButton(wrapper)!
    expect(wrapper.find('.tools .divider').attributes('aria-hidden')).toBe('true')
    expect(button.attributes('aria-haspopup')).toBe('dialog')
    expect(button.attributes('aria-pressed')).toBeUndefined()
    expect(wrapper.findAll('.tools button').at(-1)!.text()).toBe('History')
  })

  it('is absent when the viewer has no map tools', () => {
    const store = useHexMapStore()
    store.dmView = false
    expect(store.may('mapTools')).toBe(false)
    expect(historyButton(mount(DmToolbar))).toBeUndefined()
  })

  it('opens the map history dialog', async () => {
    const wrapper = mount(DmToolbar, { attachTo: document.body })
    await historyButton(wrapper)!.trigger('click')
    await nextTick()
    expect(wrapper.find('dialog h2').text()).toBe('Map history')
    wrapper.unmount()
  })

  it('announces a rewind in a status region', async () => {
    const store = useHexMapStore()
    store.addEntity('Ann', 'npc', 'dm')
    store.addEntity('Bo', 'npc', 'dm')
    const wrapper = mount(DmToolbar, { attachTo: document.body })
    expect(wrapper.find('[role="status"]').text()).toBe('')
    wrapper.findComponent(MapHistory).vm.$emit('rewound', 'the start')
    await nextTick()
    await nextTick()
    expect(wrapper.find('[role="status"]').text()).toMatch(
      /^Map rewound to the start\. (Ctrl|Cmd)\+Z undoes it\.$/,
    )
    wrapper.unmount()
  })

  it('clears the status after 5 s and re-announces the same text', async () => {
    vi.useFakeTimers()
    try {
      const wrapper = mount(DmToolbar, { attachTo: document.body })
      const status = () => wrapper.find('[role="status"]')
      const say = async () => {
        wrapper.findComponent(MapHistory).vm.$emit('rewound', 'the start')
        await nextTick()
        await nextTick()
      }
      await say()
      expect(status().text()).not.toBe('')
      await vi.advanceTimersByTimeAsync(4000)
      await say()
      expect(status().text()).not.toBe('')
      await vi.advanceTimersByTimeAsync(4000)
      expect(status().text()).not.toBe('')
      await vi.advanceTimersByTimeAsync(1100)
      expect(status().text()).toBe('')
      wrapper.unmount()
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('DmToolbar usage stats', () => {
  it('counts a tool when it is picked', async () => {
    const wrapper = mount(DmToolbar)
    await toolButton(wrapper, 'paint terrain').trigger('click')
    await toolButton(wrapper, 'river').trigger('click')
    expect(vi.mocked(capture).mock.calls).toEqual([
      ['tool_used', { tool: 'paint' }],
      ['tool_used', { tool: 'river' }],
    ])
  })

  it('does not count picking the tool already in hand', async () => {
    expect(useHexMapStore().dmTool).toBe('select')
    await toolButton(mount(DmToolbar), 'select').trigger('click')
    expect(capture).not.toHaveBeenCalled()
  })

  it('counts nothing per stroke or per hex painted', async () => {
    const store = useHexMapStore()
    const wrapper = mount(DmToolbar)
    await toolButton(wrapper, 'paint terrain').trigger('click')
    vi.mocked(capture).mockClear()

    store.startStroke({ q: 0, r: 0 })
    store.continueStroke({ q: 1, r: 0 })
    store.continueStroke({ q: 2, r: 0 })
    store.endStroke()
    await wrapper.find('.brush input').setValue('2')

    expect(capture).not.toHaveBeenCalled()
  })
})

// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it } from 'vitest'
import { defineComponent, h, nextTick, ref } from 'vue'
import { useHexMapStore } from '../stores/hexMap'
import { useSessionStore } from '../stores/session'
import MapHistory from './MapHistory.vue'

const settle = async (): Promise<void> => {
  await nextTick()
  await nextTick()
}

const mountOpen = async (props: { confirmTarget?: string | null } = {}) => {
  const open = ref(true)
  const rewound: string[] = []
  const wrapper = mount(
    defineComponent({
      render: () =>
        h(MapHistory, {
          modelValue: open.value,
          'onUpdate:modelValue': (value: boolean) => (open.value = value),
          onRewound: (point: string) => rewound.push(point),
          ...props,
        }),
    }),
    { attachTo: document.body },
  )
  await settle()
  return { wrapper, open, rewound }
}

type Wrapper = Awaited<ReturnType<typeof mountOpen>>['wrapper']

const headers = (wrapper: Wrapper) => wrapper.findAll('.row.header')
const entries = (wrapper: Wrapper) => wrapper.findAll('.row.entry')
const button = (wrapper: Wrapper, label: string) =>
  wrapper.findAll('button').find((one) => one.text() === label)

const rewinds = () => useHexMapStore().journal.filter((one) => one.cause === 'rewind')

beforeEach(() => {
  setActivePinia(createPinia())
  document.body.innerHTML = ''
})

describe('the map history dialog', () => {
  it('shows an empty state with only Close', async () => {
    const { wrapper } = await mountOpen()
    expect(wrapper.text()).toContain('No changes yet.')
    expect(wrapper.find('.list').exists()).toBe(false)
    expect(button(wrapper, 'Close')).toBeTruthy()
    expect(button(wrapper, 'Rewind map')).toBeUndefined()
  })

  it('groups consecutive entries of one turn under a header, newest first', async () => {
    const store = useHexMapStore()
    store.addEntity('Ann', 'npc', 'dm')
    store.addEntity('Bo', 'npc', 'dm')
    store.advanceTurn()
    store.addEntity('Cy', 'npc', 'dm')
    const { wrapper } = await mountOpen()

    expect(wrapper.find('.count').text()).toBe('4 changes')
    expect(wrapper.find('.now').text()).toContain('Now')
    const heads = headers(wrapper)
    expect(heads.map((one) => one.find('.turn').text())).toEqual(['turn 1', 'turn 0'])
    expect(entries(wrapper).map((one) => one.find('.summary').text())).toEqual([
      'Added Cy',
      expect.stringMatching(/^Turn passed to/),
      'Added Bo',
      'Added Ann',
    ])
  })

  it('shows a window of 100 entries and pages older ones in', async () => {
    const store = useHexMapStore()
    for (let i = 0; i < 130; i++) store.addEntity(`E${i}`, 'npc', 'dm')
    const { wrapper } = await mountOpen()

    expect(entries(wrapper)).toHaveLength(100)
    expect(wrapper.find('.count').text()).toBe('130 changes')
    await button(wrapper, 'Show older changes')!.trigger('click')
    expect(entries(wrapper)).toHaveLength(130)
    expect(button(wrapper, 'Show older changes')).toBeUndefined()
  })

  it('repeats a header as continued when the window cuts its group', async () => {
    const store = useHexMapStore()
    store.addEntity('Early', 'npc', 'dm')
    for (let i = 0; i < 8; i++) store.advanceTurn()
    store.addEntity('Mid', 'npc', 'dm')
    store.advanceTurn()
    store.addEntity('Late', 'npc', 'dm')
    const { wrapper } = await mountOpen()
    await wrapper.find('.jump select').setValue('1')
    store.addEntity('Newer', 'npc', 'dm')
    await settle()

    expect(entries(wrapper)[0].find('.summary').text()).toBe('Added Mid')
    expect(headers(wrapper)[0].find('.turn').text()).toBe('(continued)')
  })

  it('jumps to a day and offers a way back to now', async () => {
    const store = useHexMapStore()
    store.addEntity('Early', 'npc', 'dm')
    for (let i = 0; i < 9; i++) store.advanceTurn()
    store.addEntity('Late', 'npc', 'dm')
    const { wrapper } = await mountOpen()

    const select = wrapper.find('.jump select')
    expect(select.findAll('option').map((one) => one.text())).toEqual(['Day 2', 'Day 1'])
    expect(wrapper.find('.now').exists()).toBe(true)

    await select.setValue('1')
    expect(wrapper.find('.now').exists()).toBe(false)
    expect(entries(wrapper)[0].find('.summary').text()).toMatch(/^Turn passed to/)
    await button(wrapper, 'Back to now')!.trigger('click')
    expect(wrapper.find('.now').exists()).toBe(true)
  })

  it('hides the jump control while the journal fits in one day', async () => {
    useHexMapStore().addEntity('Ann', 'npc', 'dm')
    const { wrapper } = await mountOpen()
    expect(wrapper.find('.jump').exists()).toBe(false)
  })

  it('focuses the first radio when it opens', async () => {
    useHexMapStore().addEntity('Ann', 'npc', 'dm')
    const { wrapper } = await mountOpen()
    expect(document.activeElement).toBe(wrapper.find('.list input').element)
  })

  it('disables Rewind map until a change before the newest is picked', async () => {
    const store = useHexMapStore()
    store.addEntity('Ann', 'npc', 'dm')
    store.addEntity('Bo', 'npc', 'dm')
    const { wrapper } = await mountOpen()
    const rewind = button(wrapper, 'Rewind map')!

    expect(rewind.attributes('disabled')).toBeDefined()
    expect(wrapper.find('.summary-line').text()).toContain('Pick a change')
    await entries(wrapper)[0].find('input').setValue(true)
    expect(rewind.attributes('disabled')).toBeDefined()
    expect(wrapper.find('.summary-line').text()).toBe('The map is already at this point.')
    await entries(wrapper)[1].find('input').setValue(true)
    expect(rewind.attributes('disabled')).toBeUndefined()
    expect(wrapper.find('.summary-line').text()).toContain('1 later change stays in the history.')
  })
})

describe('confirming a rewind', () => {
  const pick = async (wrapper: Wrapper, index: number) => {
    await entries(wrapper)[index].find('input').setValue(true)
    await button(wrapper, 'Rewind map')!.trigger('click')
    await settle()
  }

  const confirmDialog = (wrapper: Wrapper) =>
    wrapper.findAll('dialog').find((one) => one.text().includes('The map goes back'))

  it('asks first, with the counts, and focuses Keep the map', async () => {
    const store = useHexMapStore()
    store.addEntity('Ann', 'npc', 'dm')
    store.addEntity('Bo', 'npc', 'dm')
    store.addEntity('Cy', 'npc', 'dm')
    const { wrapper } = await mountOpen()
    await pick(wrapper, 2)

    const text = confirmDialog(wrapper)!.text()
    expect(text).toContain('Rewind the map?')
    expect(text).toContain('just after "Added Ann"')
    expect(text).toContain('2 later changes stay in the history.')
    expect(text).not.toContain('Players in the session')
    expect(rewinds()).toHaveLength(0)
    expect((document.activeElement as HTMLElement).textContent).toBe('Keep the map')
  })

  it('names the players line only while hosting', async () => {
    const store = useHexMapStore()
    store.addEntity('Ann', 'npc', 'dm')
    store.addEntity('Bo', 'npc', 'dm')
    useSessionStore().role = 'host'
    const { wrapper } = await mountOpen()
    await pick(wrapper, 1)
    expect(confirmDialog(wrapper)!.text()).toContain(
      'Players in the session see the rewound map at once.',
    )
  })

  it('keeps the selection and the map when cancelled', async () => {
    const store = useHexMapStore()
    store.addEntity('Ann', 'npc', 'dm')
    store.addEntity('Bo', 'npc', 'dm')
    const { wrapper, open } = await mountOpen()
    await pick(wrapper, 1)
    await button(wrapper, 'Keep the map')!.trigger('click')
    await settle()

    expect(rewinds()).toHaveLength(0)
    expect(store.entities).toHaveLength(3)
    expect(open.value).toBe(true)
    expect((entries(wrapper)[1].find('input').element as HTMLInputElement).checked).toBe(true)
  })

  it('rewinds once, closes and reports where to', async () => {
    const store = useHexMapStore()
    store.addEntity('Ann', 'npc', 'dm')
    store.addEntity('Bo', 'npc', 'dm')
    const { wrapper, open, rewound } = await mountOpen()
    await pick(wrapper, 1)
    const buttons = confirmDialog(wrapper)!.findAll('button')
    await buttons.find((one) => one.text() === 'Rewind map')!.trigger('click')
    await settle()

    expect(rewinds()).toHaveLength(1)
    expect(store.entities.map((one) => one.name)).toEqual(['the party', 'Ann'])
    expect(open.value).toBe(false)
    expect(rewound).toHaveLength(1)
    expect(rewound[0]).toContain('after "Added Ann"')
  })

  it('rewinds to the start from the oldest header', async () => {
    const store = useHexMapStore()
    store.addEntity('Ann', 'npc', 'dm')
    const { wrapper } = await mountOpen()
    await headers(wrapper)[0].find('input').setValue(true)
    expect(wrapper.find('.summary-line').text()).toContain('Restores the map to the start of')
    await button(wrapper, 'Rewind map')!.trigger('click')
    await settle()
    await confirmDialog(wrapper)!
      .findAll('button')
      .find((one) => one.text() === 'Rewind map')!
      .trigger('click')
    expect(store.entities.map((one) => one.name)).toEqual(['the party'])
    expect(rewinds()).toHaveLength(1)
  })

  const dismissals: [string, (wrapper: Wrapper) => Promise<void>][] = [
    ['Keep the map', (wrapper) => button(wrapper, 'Keep the map')!.trigger('click')],
    [
      'Esc',
      async (wrapper) => {
        confirmDialog(wrapper)!.element.dispatchEvent(new Event('close'))
      },
    ],
    [
      'the close button',
      (wrapper) => confirmDialog(wrapper)!.find('button.close').trigger('click'),
    ],
  ]

  it.each(dismissals)('returns focus to Rewind map after %s', async (_name, dismiss) => {
    const store = useHexMapStore()
    store.addEntity('Ann', 'npc', 'dm')
    store.addEntity('Bo', 'npc', 'dm')
    const { wrapper } = await mountOpen()
    await pick(wrapper, 1)
    await dismiss(wrapper)
    await settle()
    const active = document.activeElement as HTMLElement
    expect(active.textContent?.trim()).toBe('Rewind map')
    expect(wrapper.find('.footer').element.contains(active)).toBe(true)
  })

  it('returns focus to what opened the dialog after a rewind', async () => {
    const store = useHexMapStore()
    store.addEntity('Ann', 'npc', 'dm')
    store.addEntity('Bo', 'npc', 'dm')
    const opener = document.createElement('button')
    document.body.append(opener)
    opener.focus()
    const { wrapper } = await mountOpen()
    await pick(wrapper, 1)
    await confirmDialog(wrapper)!
      .findAll('button')
      .find((one) => one.text() === 'Rewind map')!
      .trigger('click')
    await settle()
    await settle()
    expect(document.activeElement).toBe(opener)
  })

  it('words a header that is not the oldest and counts what stays', async () => {
    const store = useHexMapStore()
    store.addEntity('Ann', 'npc', 'dm')
    store.advanceTurn()
    store.addEntity('Cy', 'npc', 'dm')
    const { wrapper } = await mountOpen()
    await headers(wrapper)[0].find('input').setValue(true)
    expect(wrapper.find('.summary-line').text()).toMatch(
      /^Restores the map to the start of \w+, day 1\.\s?1 later change stays in the history\.$/,
    )
    await button(wrapper, 'Rewind map')!.trigger('click')
    await settle()
    const text = confirmDialog(wrapper)!.text()
    expect(text).toMatch(/The map goes back to the start of \w+, day 1\./)
    expect(text).toContain('1 later change stays in the history.')
  })

  it('keeps a header selection when a new group arrives', async () => {
    const store = useHexMapStore()
    store.advanceTurn()
    store.advanceTurn()
    store.advanceTurn()
    const { wrapper } = await mountOpen()
    await headers(wrapper)[1].find('input').setValue(true)
    const before = wrapper.find('.summary-line').text()
    store.advanceTurn()
    await settle()
    expect(wrapper.find('.summary-line').text()).toContain('Restores the map to the start of')
    expect(wrapper.find('.summary-line').text()).not.toBe(before)
    expect(
      headers(wrapper).filter((one) => (one.find('input').element as HTMLInputElement).checked),
    ).toHaveLength(1)
  })

  it('does not open, or announce, for a target that cannot be rewound to', async () => {
    const store = useHexMapStore()
    store.addEntity('Ann', 'npc', 'dm')
    store.addEntity('Bo', 'npc', 'dm')
    for (const target of ['nope', store.journal[1].id]) {
      const { wrapper, open, rewound } = await mountOpen({ confirmTarget: target })
      expect(confirmDialog(wrapper)).toBeUndefined()
      expect(open.value).toBe(false)
      expect(rewound).toEqual([])
    }
    expect(rewinds()).toHaveLength(0)
  })

  it('opens straight on the confirm for a given target', async () => {
    const store = useHexMapStore()
    store.addEntity('Ann', 'npc', 'dm')
    store.addEntity('Bo', 'npc', 'dm')
    const target = store.journal[0].id
    const { wrapper, open } = await mountOpen({ confirmTarget: target })

    expect(wrapper.find('.list').exists()).toBe(false)
    expect(confirmDialog(wrapper)!.text()).toContain('1 later change stays')
    expect((document.activeElement as HTMLElement).textContent).toBe('Keep the map')
    await button(wrapper, 'Keep the map')!.trigger('click')
    await settle()
    expect(open.value).toBe(false)
    expect(rewinds()).toHaveLength(0)
  })
})

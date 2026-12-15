import { describe, expect, it } from 'vitest'
import { newEntity } from './entity'
import type { EntityKind } from './entity'
import { defaultEntityName } from './naming'

const one = (name: string, kind: EntityKind = 'npc') => newEntity(name, 0, kind)

describe('defaultEntityName', () => {
  it('counts one past the entities there', () => {
    expect(defaultEntityName('npc', [one('the party', 'party')])).toBe('npc 2')
  })

  it('stays fresh after a delete', () => {
    const list = [one('the party', 'party'), one('npc 2'), one('npc 3')]
    const afterDelete = list.filter((e) => e.name !== 'npc 2')

    expect(defaultEntityName('npc', afterDelete)).toBe('npc 4')
  })

  it('is not blocked by custom names that use no number', () => {
    const list = [one('the scout'), one('the cook')]

    expect(defaultEntityName('npc', list)).toBe('npc 3')
  })

  it('keeps kinds apart', () => {
    const list = [one('the party', 'party'), one('npc 3'), one('npc 4')]

    expect(defaultEntityName('ship', list)).toBe('ship 4')
    expect(defaultEntityName('npc', list)).toBe('npc 5')
  })
})

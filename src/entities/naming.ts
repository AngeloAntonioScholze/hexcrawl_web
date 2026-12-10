import type { Entity, EntityKind } from './entity'

/**
 * The default name for a new entity: "<kind> n", counting up from one past the
 * entities already there until the name is free, so a delete never makes the
 * next one repeat a name still in use.
 */
export const defaultEntityName = (kind: EntityKind, entities: readonly Entity[]): string => {
  const taken = new Set(entities.map((one) => one.name))
  let n = entities.length + 1
  while (taken.has(`${kind} ${n}`)) n++
  return `${kind} ${n}`
}

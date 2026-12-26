import { isUnnamed } from './suggest'
import type { PlanItem, TimeBlock } from './types'

/**
 * Which activities on the calendar were really done: a plan ticked off, or something logged. A logged
 * copy of a done plan (from before ticking stopped making copies) is not counted twice.
 */
export function wasDone(blocks: TimeBlock[]): (block: TimeBlock) => boolean {
  const donePlanIds = new Set(blocks.filter((block) => block.track === 'planned' && block.status === 'done').map((block) => block.id))
  return (block) =>
    block.track === 'planned' ? block.status === 'done' : block.status !== 'skipped' && !(block.plannedBlockId && donePlanIds.has(block.plannedBlockId))
}

const nameOf = (title: string) => title.trim().toLowerCase()

/**
 * Every time each Plan item was done, latest first. A goal or milestone has the times of everything under
 * it. Something put straight on the calendar gets its own item each time, so those count by name too.
 */
export function historyByItem(blocks: TimeBlock[], plan: PlanItem[]): Map<string, TimeBlock[]> {
  const done = wasDone(blocks)
  const own = new Map<string, TimeBlock[]>()
  for (const block of blocks) {
    if (block.planItemId && done(block)) own.set(block.planItemId, [...(own.get(block.planItemId) ?? []), block])
  }
  const children = new Map<string, PlanItem[]>()
  for (const item of plan) if (item.parentId) children.set(item.parentId, [...(children.get(item.parentId) ?? []), item])
  const namesakes = new Map<string, PlanItem[]>()
  for (const item of plan) {
    if (children.has(item.id) || isUnnamed(item.title)) continue
    namesakes.set(nameOf(item.title), [...(namesakes.get(nameOf(item.title)) ?? []), item])
  }
  const found = new Map<string, TimeBlock[]>()
  const collect = (item: PlanItem): TimeBlock[] => {
    const known = found.get(item.id)
    if (known) return known
    const under = children.get(item.id)
    const all = new Set(own.get(item.id))
    if (under) for (const child of under) for (const block of collect(child)) all.add(block)
    else {
      for (const other of namesakes.get(nameOf(item.title)) ?? []) {
        // Two steps of the same name in different milestones are different things.
        if (item.origin === 'calendar' || other.origin === 'calendar') for (const block of own.get(other.id) ?? []) all.add(block)
      }
    }
    const sorted = [...all].sort((a, b) => b.date.localeCompare(a.date) || b.startMinutes - a.startMinutes)
    found.set(item.id, sorted)
    return sorted
  }
  for (const item of plan) collect(item)
  return found
}

export const minutesSpent = (times: TimeBlock[]) => times.reduce((sum, block) => sum + block.durationMinutes, 0)

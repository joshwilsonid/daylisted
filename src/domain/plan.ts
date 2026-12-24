import { createId } from './time'
import { MAX_PLAN_LEVEL, MIN_DURATION, type BlockStatus, type PlanItem, type TimeBlock } from './types'

/** Subtasks of `parentId` (null for level 1), in order. */
export function childrenOf(items: PlanItem[], parentId: string | null): PlanItem[] {
  return items.filter((item) => item.parentId === parentId).sort((a, b) => a.order - b.order)
}

/** 1 for a top-level activity, 2 for its subtasks, 3 for theirs. */
export function levelOf(items: PlanItem[], id: string): number {
  let level = 1
  let current = items.find((item) => item.id === id)
  while (current?.parentId) {
    level += 1
    current = items.find((item) => item.id === current?.parentId)
  }
  return level
}

/** How many levels an item and everything under it take up (1 for an item with no subtasks). */
export function depthOf(items: PlanItem[], id: string): number {
  const children = childrenOf(items, id)
  return 1 + (children.length ? Math.max(...children.map((child) => depthOf(items, child.id))) : 0)
}

/** The item and everything under it. */
export function subtreeIds(items: PlanItem[], id: string): string[] {
  return [id, ...childrenOf(items, id).flatMap((child) => subtreeIds(items, child.id))]
}

/** Whether `id` can sit under `parentId` without going past level 3 or under itself. */
export function canMove(items: PlanItem[], id: string, parentId: string | null): boolean {
  if (parentId === null) return true
  if (subtreeIds(items, id).includes(parentId)) return false
  return levelOf(items, parentId) + depthOf(items, id) <= MAX_PLAN_LEVEL
}

/** Put `id` under `parentId` at position `index` among its new siblings, renumbering both lists. */
export function moveItem(items: PlanItem[], id: string, parentId: string | null, index: number): PlanItem[] {
  const item = items.find((entry) => entry.id === id)
  if (!item || !canMove(items, id, parentId)) return items
  const siblings = childrenOf(items, parentId).filter((entry) => entry.id !== id)
  const at = Math.max(0, Math.min(index, siblings.length))
  const ordered = [...siblings.slice(0, at), { ...item, parentId }, ...siblings.slice(at)]
  const order = new Map(ordered.map((entry, position) => [entry.id, position]))
  const oldSiblings = childrenOf(items, item.parentId).filter((entry) => entry.id !== id)
  const oldOrder = new Map(oldSiblings.map((entry, position) => [entry.id, position]))
  return items.map((entry) => {
    if (entry.id === id) return { ...entry, parentId, order: order.get(id) ?? 0 }
    if (order.has(entry.id)) return { ...entry, order: order.get(entry.id) ?? entry.order }
    if (oldOrder.has(entry.id)) return { ...entry, order: oldOrder.get(entry.id) ?? entry.order }
    return entry
  })
}

/** A new item at the end of `parentId`'s subtasks. */
export function newPlanItem(items: PlanItem[], title: string, parentId: string | null, durationMinutes = MIN_DURATION): PlanItem {
  return {
    id: createId(),
    title: title.trim(),
    parentId,
    order: childrenOf(items, parentId).length,
    durationMinutes: Math.max(MIN_DURATION, Math.round(durationMinutes / 5) * 5),
    done: false,
    createdAt: new Date().toISOString(),
  }
}

/** The steps that actually get done, in order: the item itself, or its lowest-level subtasks. */
export function leavesOf(items: PlanItem[], id: string): PlanItem[] {
  const children = childrenOf(items, id)
  if (children.length === 0) {
    const item = items.find((entry) => entry.id === id)
    return item ? [item] : []
  }
  return children.flatMap((child) => leavesOf(items, child.id))
}

/** A step's length, or the total of its subtasks. */
export function totalMinutes(items: PlanItem[], id: string): number {
  return leavesOf(items, id).reduce((sum, leaf) => sum + leaf.durationMinutes, 0)
}

export type PlanStatus = Extract<BlockStatus, 'open' | 'in_progress' | 'done'>

/**
 * Where a Plan item stands, worked out rather than ticked twice: done when ticked in the Plan,
 * when its activity on the calendar is done, or when all its subtasks are done; in progress when
 * any part of it is under way or done; otherwise not done yet.
 */
export function planStatus(items: PlanItem[], blocks: TimeBlock[], id: string, today?: string, nowMinutes?: number): PlanStatus {
  const item = items.find((entry) => entry.id === id)
  if (!item) return 'open'
  let linked = blocks.filter((block) => block.planItemId === id && block.status !== 'skipped')
  // A repeating activity is never finished: its state is today's repeat (or, without a day, the next one).
  if (item.repeat) {
    const current = today ? linked.filter((block) => block.date === today) : linked.filter((block) => block.status !== 'done').slice(0, 1)
    if (!item.done && current.length === 0) return 'open'
    linked = current
  }
  // Split activities share an item: it's done when every part is, and under way when some are.
  if (item.done || (linked.length > 0 && linked.every((block) => block.status === 'done'))) return 'done'
  if (linked.some((block) => block.status === 'done')) return 'in_progress'
  const children = childrenOf(items, id)
  if (children.length > 0) {
    const statuses = children.map((child) => planStatus(items, blocks, child.id, today, nowMinutes))
    if (statuses.every((status) => status === 'done')) return 'done'
    return statuses.some((status) => status !== 'open') ? 'in_progress' : 'open'
  }
  const running = linked.some(
    (block) =>
      block.status === 'in_progress' ||
      (today !== undefined &&
        nowMinutes !== undefined &&
        block.date === today &&
        block.startMinutes <= nowMinutes &&
        nowMinutes < block.startMinutes + block.durationMinutes),
  )
  return running ? 'in_progress' : 'open'
}

/** The soonest calendar slot this item (or any part of it) has, if it is scheduled. */
export function scheduledFor(items: PlanItem[], blocks: TimeBlock[], id: string): TimeBlock | null {
  const ids = new Set(subtreeIds(items, id))
  const linked = blocks
    .filter((block) => block.planItemId && ids.has(block.planItemId) && block.status !== 'skipped')
    .sort((a, b) => a.date.localeCompare(b.date) || a.startMinutes - b.startMinutes)
  // Something that repeats shows its next one still to do, not the first it ever had.
  if (items.some((item) => item.repeat && ids.has(item.id))) return linked.find((block) => block.status !== 'done') ?? linked.at(-1) ?? null
  return linked[0] ?? null
}

/** The steps that have to be done before this one: everything above it in each ordered list it is in. */
export function predecessorsOf(items: PlanItem[], id: string): PlanItem[] {
  const found: PlanItem[] = []
  let current = items.find((item) => item.id === id)
  while (current?.parentId) {
    const child: PlanItem = current
    const parent = items.find((item) => item.id === child.parentId)
    if (!parent) break
    if (parent.ordered) {
      const siblings = childrenOf(items, parent.id)
      const before = siblings.slice(0, siblings.findIndex((item) => item.id === child.id))
      found.unshift(...before.filter((item) => !item.done).flatMap((item) => leavesOf(items, item.id)))
    }
    current = parent
  }
  // Something that repeats is never finished, so nothing waits for it.
  return found.filter((item) => !item.repeat)
}

/** The step this one is waiting for: the first one before it, in an ordered list, not done or cancelled. */
export function waitingOn(items: PlanItem[], blocks: TimeBlock[], id: string): PlanItem | null {
  return (
    predecessorsOf(items, id).find((item) => {
      if (planStatus(items, blocks, item.id) === 'done') return false
      const own = blocks.filter((block) => block.planItemId === item.id)
      return own.length === 0 || own.some((block) => block.status !== 'skipped')
    }) ?? null
  )
}

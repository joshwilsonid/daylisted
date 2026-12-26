import { mergeTouchingLinks } from './makeRoom'
import { fillRepeats } from './repeat'
import { childrenOf, leavesOf, levelOf, planStatus, waitingOn } from './plan'
import { clampPriority, DEFAULT_PRIORITY, priorityOf } from './priority'
import { createId } from './time'
import { MAX_PLAN_LEVEL, type AppData, type PlanItem, type TimeBlock } from './types'

/**
 * Every activity lives in the Plan, wherever it was made. This keeps the Plan and the calendar
 * in step after any change:
 *
 * - An activity on the calendar with no Plan item gets one, at level 1, marked as calendar-made.
 * - Items from the old Unscheduled list move into the Plan with their priority.
 * - A calendar-made item whose activity was deleted goes too (an unscheduled one stays).
 *
 * Returns the same object when nothing needed changing, so it is cheap to run on every update.
 */
export function syncUniversal(data: AppData): AppData {
  let plan = data.plan ?? []
  // Touching activities with the same name join up into one.
  const merged = mergeTouchingLinks(data.blocks)
  let blocks = merged.blocks
  let changed = blocks !== data.blocks
  // A Plan item whose only activity joined another one's (a duplicate's twin, say) goes too, if it is
  // an empty copy: same name and place, no steps and nothing else on the calendar.
  for (const [goneId, keptId] of merged.absorbed) {
    const gone = plan.find((item) => item.id === goneId)
    const kept = plan.find((item) => item.id === keptId)
    if (
      gone &&
      kept &&
      gone.parentId === kept.parentId &&
      gone.title.trim().toLowerCase() === kept.title.trim().toLowerCase() &&
      !plan.some((item) => item.parentId === gone.id) &&
      !blocks.some((block) => block.planItemId === gone.id)
    ) {
      plan = plan.filter((item) => item.id !== gone.id)
      changed = true
    }
  }
  const nextOrder = () => childrenOf(plan, null).length

  // 1. The old Unscheduled list becomes level 1 Plan items (or sets the priority of the one it came from).
  if (data.activities?.length) {
    for (const activity of data.activities) {
      const priority = priorityOf(activity)
      const linked = activity.planItemId ? plan.find((item) => item.id === activity.planItemId) : undefined
      if (linked) {
        // Priority belongs to the level 1 activity it is part of.
        const root = rootOf(plan, linked.id) ?? linked
        plan = plan.map((item) =>
          item.id === root.id ? { ...item, priority: Math.max(priority, item.priority ?? 1), origin: 'plan' as const } : item.id === linked.id ? { ...item, origin: 'plan' as const } : item,
        )
      } else {
        plan = [
          ...plan,
          {
            id: createId(),
            title: activity.title,
            parentId: null,
            order: nextOrder(),
            durationMinutes: activity.durationMinutes,
            done: false,
            createdAt: activity.createdAt,
            priority,
            origin: 'plan',
          },
        ]
      }
    }
    changed = true
  }

  // 1b. "In progress" isn't a status you set any more (the clock shows it): old ones are planned.
  if (blocks.some((block) => block.status === 'in_progress')) {
    blocks = blocks.map((block) => (block.status === 'in_progress' ? { ...block, status: 'open' as const } : block))
    changed = true
  }

  // 2. Every calendar activity (bar cancelled ones made only on the calendar) has a Plan item.
  const known = new Set(plan.map((item) => item.id))
  const created: PlanItem[] = []
  blocks = blocks.map((block) => {
    if (block.planItemId && known.has(block.planItemId)) return block
    if (block.status === 'skipped') return block.planItemId ? withoutLink(block) : block
    const item: PlanItem = {
      id: createId(),
      title: block.title,
      parentId: null,
      order: nextOrder() + created.length,
      durationMinutes: block.durationMinutes,
      done: false,
      createdAt: block.createdAt,
      priority: DEFAULT_PRIORITY,
      origin: 'calendar',
    }
    created.push(item)
    known.add(item.id)
    return { ...block, planItemId: item.id }
  })
  if (created.length) {
    plan = [...plan, ...created]
    changed = true
  }
  if (blocks !== data.blocks && !changed) changed = blocks.some((block, index) => block !== data.blocks[index])

  // 3. A calendar-made item with nothing left on the calendar was deleted there: remove it.
  const linked = new Set(blocks.map((block) => block.planItemId).filter(Boolean))
  //    Again for what it was in, as an Unknown goal and milestone go once they're empty.
  for (;;) {
    const parents = new Set(plan.map((item) => item.parentId))
    const kept = plan.filter((item) => item.origin !== 'calendar' || linked.has(item.id) || parents.has(item.id))
    if (kept.length === plan.length) break
    plan = kept
    changed = true
  }

  // 5. Only steps (level 3) from the Plan go on the calendar. A goal or milestone found there
  //    with no steps of its own (from before this rule, or moved up a level) gets a step of the
  //    same name, and its time on the calendar becomes that step's.
  const shallow = plan.filter(
    (item) =>
      !calendarReady(plan, item) &&
      childrenOf(plan, item.id).length === 0 &&
      blocks.some((block) => block.planItemId === item.id && block.status !== 'done' && block.status !== 'skipped'),
  )
  for (const item of shallow) {
    let parentId = item.id
    for (let level = levelOf(plan, item.id) + 1; level <= MAX_PLAN_LEVEL; level += 1) {
      const step: PlanItem = {
        id: createId(),
        title: item.title,
        parentId,
        order: 0,
        durationMinutes: item.durationMinutes,
        done: false,
        createdAt: new Date().toISOString(),
        origin: 'plan',
        ...(item.emoji === undefined ? {} : { emoji: item.emoji }),
      }
      plan = [...plan, step]
      parentId = step.id
    }
    const stepId = parentId
    blocks = blocks.map((block) => (block.planItemId === item.id ? { ...block, planItemId: stepId } : block))
    changed = true
  }

  // 4. A tier's length is the total of its children, all the way down.
  const parents = new Set(plan.map((item) => item.parentId).filter(Boolean))
  if (parents.size) {
    const totals = new Map<string, number>()
    const total = (id: string): number => {
      const cached = totals.get(id)
      if (cached !== undefined) return cached
      const children = childrenOf(plan, id)
      const self = plan.find((item) => item.id === id)
      const value = children.length ? children.reduce((sum, child) => sum + total(child.id), 0) : (self?.durationMinutes ?? 0)
      totals.set(id, value)
      return value
    }
    if (plan.some((item) => parents.has(item.id) && item.durationMinutes !== total(item.id))) {
      plan = plan.map((item) => (parents.has(item.id) ? { ...item, durationMinutes: total(item.id) } : item))
      changed = true
    }
  }

  // 6. Repeating activities stay filled in on the calendar two weeks ahead.
  if (plan.some((item) => item.repeat)) {
    const filled = fillRepeats(blocks, plan)
    if (filled.changed) {
      blocks = filled.blocks
      plan = filled.plan
      changed = true
    }
  }

  // 7. Its goal and milestone used to be copied into the notes; that is the Part of field now.
  const titles = new Set(plan.map((item) => item.title.trim()))
  if (blocks.some((block) => isPathNote(block, titles))) {
    blocks = blocks.map((block) => (isPathNote(block, titles) ? { ...block, notes: undefined } : block))
    changed = true
  }

  if (!changed) return data
  return { ...data, plan, blocks, activities: [] }
}

function withoutLink(block: TimeBlock): TimeBlock {
  const copy = { ...block }
  delete copy.planItemId
  return copy
}

/**
 * Whether an item may have time on the calendar: a step (level 3), or a one-off made straight
 * on the calendar. Goals and milestones get there through their steps.
 */
export function calendarReady(plan: PlanItem[], item: PlanItem): boolean {
  return item.origin === 'calendar' || levelOf(plan, item.id) >= MAX_PLAN_LEVEL
}

/** A step is on the calendar when it has a slot there that isn't cancelled. */
export function isOnCalendar(blocks: TimeBlock[], itemId: string): boolean {
  return blocks.some((block) => block.planItemId === itemId && block.status !== 'skipped')
}

/** Whether any step under (or of) an item is still waiting for a time and isn't done. */
export function hasUnscheduled(plan: PlanItem[], blocks: TimeBlock[], itemId: string): boolean {
  if (planStatus(plan, blocks, itemId) === 'done') return false
  return leavesOf(plan, itemId).some((leaf) => !isOnCalendar(blocks, leaf.id) && planStatus(plan, blocks, leaf.id) !== 'done')
}

/** The Unscheduled list: level 1 items still waiting for a time, highest priority first. */
export function unscheduledRoots(plan: PlanItem[], blocks: TimeBlock[]): PlanItem[] {
  return childrenOf(plan, null)
    .filter((item) => hasUnscheduled(plan, blocks, item.id))
    .sort((a, b) => planPriority(b) - planPriority(a) || a.order - b.order)
}

/** The steps of an item that still need a time, in Plan order. */
export function unscheduledChildren(plan: PlanItem[], blocks: TimeBlock[], itemId: string): PlanItem[] {
  return childrenOf(plan, itemId).filter((item) => hasUnscheduled(plan, blocks, item.id))
}

/** The first step to do next: the top Unscheduled item's first waiting step. */
export function nextUnscheduledStep(plan: PlanItem[], blocks: TimeBlock[]): PlanItem | null {
  for (const root of unscheduledRoots(plan, blocks)) {
    const step = leavesOf(plan, root.id).find(
      (leaf) =>
        calendarReady(plan, leaf) &&
        !isOnCalendar(blocks, leaf.id) &&
        planStatus(plan, blocks, leaf.id) !== 'done' &&
        !waitingOn(plan, blocks, leaf.id),
    )
    if (step) return step
  }
  return null
}

export function planPriority(item: PlanItem): number {
  return clampPriority(item.priority ?? DEFAULT_PRIORITY)
}

/** The level 1 item an item belongs to. */
export function rootOf(plan: PlanItem[], itemId: string): PlanItem | undefined {
  let current = plan.find((item) => item.id === itemId)
  while (current?.parentId) {
    const parentId: string = current.parentId
    current = plan.find((item) => item.id === parentId)
  }
  return current
}

/** Notes that are only a copy of its goal and milestone ("Goal › Milestone"), written when it was scheduled. */
function isPathNote(block: TimeBlock, titles: Set<string>): boolean {
  const notes = block.notes?.trim()
  if (!block.planItemId || !notes) return false
  return notes.split(' › ').every((part) => titles.has(part.trim()))
}

/** An item's colour: its own, else its milestone's, else its goal's (undefined if none has one). */
export function goalColor(plan: PlanItem[], itemId: string | undefined): string | undefined {
  for (let current = plan.find((item) => item.id === itemId); current; ) {
    if (current.color) return current.color
    const parentId = current.parentId
    current = parentId ? plan.find((item) => item.id === parentId) : undefined
  }
  return undefined
}

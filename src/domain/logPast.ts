import { isUnfinishedPlan, touchBlock } from './blocks'
import { waitingOn } from './plan'
import { nowMinutes, todayISO } from './time'
import type { AppData, PlanItem, TimeBlock } from './types'

/** Its time is over. */
export function isOver(block: Pick<TimeBlock, 'date' | 'startMinutes' | 'durationMinutes'>, now = new Date()): boolean {
  const today = todayISO(now)
  return block.date < today || (block.date === today && block.startMinutes + block.durationMinutes <= nowMinutes(now))
}

export interface Edited {
  /** Activities the user may have changed: only those that did change count. */
  mine?: string[]
  /** Activities the user did change, in a way that doesn't show on the activity itself (where it's filed). */
  edited?: string[]
  /** Plan steps the user has just put on the calendar. */
  placed?: string[]
}

export interface LoggedPast {
  data: AppData
  logged: TimeBlock[]
  /** Logged by an edit, and since moved to a time still to come: planned again. */
  planned: TimeBlock[]
  /** Not logged, because an ordered list has an earlier step to finish first. */
  held: { title: string; first: PlanItem } | null
}

export const logKey = (id: string) => `log:${id}`

/**
 * Editing something whose time is over says what happened, so it's logged as done rather than left as
 * a plan that was missed. `before` is the calendar as it was before the edit.
 */
export function logPast(before: AppData, asked: AppData, by: Edited, skip: ReadonlySet<string> = new Set(), now = new Date()): LoggedPast {
  const mine = new Set(by.mine)
  const edited = new Set(by.edited)
  const placed = new Set(by.placed)
  const old = new Map(before.blocks.map((block) => [block.id, block]))
  const touched = (block: TimeBlock) => {
    if (edited.has(block.id)) return true
    const was = old.get(block.id)
    if (!was) return mine.has(block.id) || Boolean(block.planItemId && placed.has(block.planItemId))
    // Ticking and unticking say for themselves whether it's done.
    return (
      mine.has(block.id) &&
      was.status === block.status &&
      (['date', 'startMinutes', 'durationMinutes', 'title', 'notes', 'improve', 'planItemId'] as const).some((key) => was[key] !== block[key])
    )
  }
  const logged: TimeBlock[] = []
  const planned: TimeBlock[] = []
  let held: LoggedPast['held'] = null
  let blocks = asked.blocks
  // Earliest first, so steps of an ordered list logged together don't wait for each other.
  const candidates = asked.blocks.filter(touched).sort((a, b) => a.date.localeCompare(b.date) || a.startMinutes - b.startMinutes)
  for (const block of candidates) {
    let next: TimeBlock
    if (isUnfinishedPlan(block) && isOver(block, now) && !skip.has(logKey(block.id))) {
      const first = block.planItemId ? waitingOn(asked.plan ?? [], blocks, block.planItemId) : null
      if (first) {
        held = { title: block.title, first }
        continue
      }
      next = touchBlock(block, { status: 'done', loggedByEdit: true }, now)
      logged.push(next)
    } else if (block.loggedByEdit && block.status === 'done' && !isOver(block, now)) {
      next = touchBlock(block, { status: 'open', loggedByEdit: undefined }, now)
      planned.push(next)
    } else continue
    blocks = blocks.map((entry) => (entry.id === block.id ? next : entry))
  }
  return { data: blocks === asked.blocks ? asked : { ...asked, blocks }, logged, planned, held }
}

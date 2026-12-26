import { isUnfinishedPlan } from './blocks'
import { childrenOf, leavesOf, planStatus, waitingOn } from './plan'
import { pathOf } from './scheduling'
import type { PlanItem, TimeBlock } from './types'
import { calendarReady, isOnCalendar, unscheduledRoots } from './universal'

/** Names an activity has before it's given one. */
const UNNAMED = new Set(['', 'new activity', 'logged activity', 'activity'])
const norm = (text: string) => text.replace(/\s+/g, ' ').trim().toLowerCase()
export const isUnnamed = (title: string) => UNNAMED.has(norm(title))

export interface Suggestion {
  id: string
  title: string
  /** "Goal › Milestone", or empty for something on its own. */
  path: string
  /** It was planned earlier and missed. */
  missed: boolean
}

/**
 * What's in Unscheduled that matches a title being typed, best first: missed ones and then by priority,
 * as that list has them. A name that starts with it comes before a later word that does, then anywhere in the name, then
 * its goal or milestone. Nothing typed yet: the top of the list. Steps waiting for an earlier one are left out.
 */
export function suggestUnscheduled(plan: PlanItem[], blocks: TimeBlock[], missed: TimeBlock[], text: string, exceptId?: string, limit = 6): Suggestion[] {
  const typed = isUnnamed(text) ? '' : norm(text)
  const missedIds = new Set(missed.map((block) => block.planItemId))
  const waiting = unscheduledRoots(plan, blocks)
    .flatMap((root) => leavesOf(plan, root.id))
    .filter((leaf) => !isOnCalendar(blocks, leaf.id) && planStatus(plan, blocks, leaf.id) !== 'done')
  const listed = [...missedIds].flatMap((id) => plan.find((item) => item.id === id) ?? [])
  const rank = (title: string, path: string) => {
    const name = norm(title)
    if (name.startsWith(typed)) return 0
    if (name.includes(` ${typed}`)) return 1
    if (name.includes(typed)) return 2
    return norm(path).includes(typed) ? 3 : -1
  }
  return [...new Set([...listed, ...waiting])]
    .filter((item) => item.id !== exceptId && !isUnnamed(item.title) && !waitingOn(plan, blocks, item.id))
    .map((item) => {
      const path = pathOf(plan, item.id).join(' › ')
      return { id: item.id, title: item.title, path, missed: missedIds.has(item.id), rank: rank(item.title, path) }
    })
    .filter((entry) => entry.rank >= 0)
    .sort((a, b) => a.rank - b.rank)
    .slice(0, limit)
    .map(({ id, title, path, missed }) => ({ id, title, path, missed }))
}

export interface RepeatSuggestion {
  id: string
  title: string
  emoji?: string
  /** "Goal › Milestone", or empty for something on its own. */
  path: string
  /** Its next time on the calendar, if it has one. */
  next: TimeBlock | null
}

/**
 * Activities that could start repeating, matching a title being typed: the one on now, then what's
 * next on the calendar, then what's waiting in Unscheduled. Finished ones, ones that already repeat
 * and steps waiting for an earlier one are left out.
 */
export function suggestRepeats(plan: PlanItem[], blocks: TimeBlock[], text: string, today: string, minute: number, limit = 6): RepeatSuggestion[] {
  const typed = norm(text)
  const at = (block: TimeBlock | null) => (block ? `${block.date} ${String(block.startMinutes).padStart(4, '0')}` : '9999')
  const seen = new Set<string>()
  return plan
    .filter(
      (item) =>
        !item.repeat &&
        !isUnnamed(item.title) &&
        childrenOf(plan, item.id).length === 0 &&
        calendarReady(plan, item) &&
        planStatus(plan, blocks, item.id) !== 'done' &&
        !waitingOn(plan, blocks, item.id),
    )
    .map((item) => ({ id: item.id, title: item.title, emoji: item.emoji, path: pathOf(plan, item.id).join(' › '), next: nextSlot(blocks, item.id, today, minute) }))
    .filter((entry) => norm(`${entry.title} ${entry.path}`).includes(typed))
    .sort((a, b) => Number(norm(b.title).includes(typed)) - Number(norm(a.title).includes(typed)) || at(a.next).localeCompare(at(b.next)))
    .filter((entry) => {
      const key = norm(`${entry.path} › ${entry.title}`)
      return !seen.has(key) && seen.add(key)
    })
    .slice(0, limit)
}

/** The slot an activity is in now, or its next one. */
export function nextSlot(blocks: TimeBlock[], itemId: string, today: string, minute: number): TimeBlock | null {
  return (
    blocks
      .filter(
        (block) =>
          block.planItemId === itemId &&
          isUnfinishedPlan(block) &&
          (block.date > today || (block.date === today && block.startMinutes + block.durationMinutes > minute)),
      )
      .sort((a, b) => a.date.localeCompare(b.date) || a.startMinutes - b.startMinutes)[0] ?? null
  )
}

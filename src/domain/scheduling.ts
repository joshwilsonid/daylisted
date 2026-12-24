import { createBlock, isFixed, touchBlock } from './blocks'
import { makeRoom } from './makeRoom'
import { leavesOf, planStatus, subtreeIds } from './plan'
import { OVERRUN_GRACE } from './reschedule'
import { addDaysISO, nowMinutes, snapUp, todayISO } from './time'
import { DAY_MINUTES, MIN_DURATION, type PlanItem, type TimeBlock } from './types'
import { calendarReady, planPriority, rootOf, unscheduledRoots } from './universal'

/** Plans are made up to here; the rest of the evening stays free. */
export const DAY_END = 22 * 60
/** Plan my day starts no earlier than this on a day that hasn't begun. */
export const DAY_START = 9 * 60

export interface Gap {
  start: number
  end: number
}

const isOpenPlan = (block: TimeBlock) => block.track === 'planned' && (block.status === 'open' || block.status === 'in_progress')
const endOf = (block: TimeBlock) => block.startMinutes + block.durationMinutes

/** Parents' titles, goal first: "Work › Build Daylisted". */
export function pathOf(plan: PlanItem[], id: string): string[] {
  const titles: string[] = []
  let current = plan.find((item) => item.id === id)
  while (current?.parentId) {
    const parentId: string = current.parentId
    const parent = plan.find((item) => item.id === parentId)
    if (!parent) break
    titles.unshift(parent.title)
    current = parent
  }
  return titles
}

/**
 * The steps under an item still waiting for a time, split into those that may go on the calendar
 * and goals or milestones that need steps first.
 */
export function waitingSteps(plan: PlanItem[], blocks: TimeBlock[], id: string): { steps: PlanItem[]; needSteps: PlanItem[] } {
  const live = new Set(blocks.filter((block) => block.planItemId && block.status !== 'skipped').map((block) => block.planItemId))
  const waiting = leavesOf(plan, id).filter((leaf) => !live.has(leaf.id) && planStatus(plan, blocks, leaf.id) !== 'done')
  return { steps: waiting.filter((leaf) => calendarReady(plan, leaf)), needSteps: waiting.filter((leaf) => !calendarReady(plan, leaf)) }
}

function stepBlock(leaf: PlanItem, date: string, start: number, now: Date): TimeBlock {
  // What it is part of comes from the Plan (shown as Part of), not copied into its notes.
  return createBlock(
    {
      date,
      track: 'planned',
      title: leaf.title,
      startMinutes: start,
      durationMinutes: leaf.durationMinutes,
      planItemId: leaf.id,
      source: 'manual',
      exact: true,
    },
    now,
  )
}

/** Put steps on the calendar one after another from `start`, making room as anything added does. */
export function placeSteps(blocks: TimeBlock[], steps: PlanItem[], date: string, start: number, now = new Date()): TimeBlock[] {
  let next = blocks
  let at = start
  for (const leaf of steps) {
    const block = stepBlock(leaf, date, at, now)
    next = [...makeRoom(next, block, now).blocks, block]
    at += leaf.durationMinutes
  }
  return next
}

/** Take an item's unfinished slots off the calendar; it waits in Unscheduled again. */
export function unscheduleItem(blocks: TimeBlock[], plan: PlanItem[], id: string): { blocks: TimeBlock[]; plan: PlanItem[]; removed: number } {
  const ids = new Set(subtreeIds(plan, id))
  const gone = (block: TimeBlock) => Boolean(block.planItemId && ids.has(block.planItemId) && block.status !== 'done' && block.track === 'planned')
  return {
    blocks: blocks.filter((block) => !gone(block)),
    plan: plan.map((item) => (ids.has(item.id) ? { ...item, origin: 'plan' as const } : item)),
    removed: blocks.filter(gone).length,
  }
}

/** Free time on a day between two times: everything not taken by an activity that isn't cancelled. */
export function freeGaps(blocks: TimeBlock[], date: string, from: number, until: number): Gap[] {
  const busy = blocks
    .filter((block) => block.date === date && block.status !== 'skipped')
    .map((block) => ({ start: block.startMinutes, end: endOf(block) }))
    .sort((a, b) => a.start - b.start)
  const gaps: Gap[] = []
  let cursor = from
  for (const slot of busy) {
    if (slot.end <= cursor) continue
    if (slot.start >= until) break
    if (slot.start > cursor) gaps.push({ start: cursor, end: Math.min(slot.start, until) })
    cursor = Math.max(cursor, slot.end)
  }
  if (cursor < until) gaps.push({ start: cursor, end: until })
  return gaps.filter((gap) => gap.end - gap.start >= MIN_DURATION)
}

/** Where the day's planning starts: now (rounded up to 5 minutes) today, 9am on a later day. */
export function planningStart(date: string, now = new Date()): number {
  const today = todayISO(now)
  if (date < today) return DAY_END
  if (date > today) return DAY_START
  return snapUp(nowMinutes(now), MIN_DURATION)
}

export interface PlannedDay {
  blocks: TimeBlock[]
  /** Steps put on the calendar, in the order they were placed. */
  placed: TimeBlock[]
  /** Steps that were waiting but didn't fit before the end of the day. */
  left: number
}

/**
 * Plan my day: fill the free time with waiting steps, highest-priority goal first, each goal's
 * steps in their Plan order. Nothing already on the calendar moves; a step that doesn't fit in
 * any gap is left for another day, along with the steps after it in that goal.
 */
export function planDay(blocks: TimeBlock[], plan: PlanItem[], date: string, now = new Date(), until = DAY_END): PlannedDay {
  const gaps = freeGaps(blocks, date, planningStart(date, now), until)
  let next = blocks
  const placed: TimeBlock[] = []
  let left = 0
  for (const root of unscheduledRoots(plan, blocks)) {
    const { steps } = waitingSteps(plan, blocks, root.id)
    let after = 0
    for (let index = 0; index < steps.length; index += 1) {
      const leaf = steps[index]
      const at = gaps.findIndex((gap) => Math.max(gap.start, after) + leaf.durationMinutes <= gap.end)
      if (at === -1) {
        left += steps.length - index
        break
      }
      const gap = gaps[at]
      const start = Math.max(gap.start, after)
      const block = stepBlock(leaf, date, start, now)
      next = [...next, block]
      placed.push(block)
      after = start + leaf.durationMinutes
      const pieces = [
        { start: gap.start, end: start },
        { start: after, end: gap.end },
      ].filter((piece) => piece.end - piece.start >= MIN_DURATION)
      gaps.splice(at, 1, ...pieces)
    }
  }
  return { blocks: next, placed, left }
}

/** Priority of the goal an activity belongs to; one-offs count as the default. */
function priorityOf(plan: PlanItem[], block: TimeBlock): number {
  const root = block.planItemId ? rootOf(plan, block.planItemId) : undefined
  return root ? planPriority(root) : planPriority({ priority: undefined } as PlanItem)
}

export interface MovedMissed {
  blocks: TimeBlock[]
  /** The activities as they were before they moved. */
  moved: TimeBlock[]
}

/**
 * Missed today (ended over 15 minutes ago and not ticked): move each to the next free time today,
 * highest priority first. Fixed ones don't move: their time has simply gone. Whatever has no room left stays where it was, in the Missed list.
 */
export function rescheduleMissed(blocks: TimeBlock[], plan: PlanItem[], now = new Date(), keep: ReadonlySet<string> = new Set()): MovedMissed {
  const today = todayISO(now)
  const minute = nowMinutes(now)
  const missed = blocks
    .filter((block) => block.date === today && isOpenPlan(block) && !isFixed(block) && !keep.has(block.id) && endOf(block) + OVERRUN_GRACE <= minute)
    .sort((a, b) => priorityOf(plan, b) - priorityOf(plan, a) || a.startMinutes - b.startMinutes)
  let next = blocks
  const moved: TimeBlock[] = []
  for (const block of missed) {
    const others = next.filter((item) => item.id !== block.id)
    const gap = freeGaps(others, today, snapUp(minute, MIN_DURATION), DAY_MINUTES).find(
      (slot) => slot.end - slot.start >= block.durationMinutes,
    )
    if (!gap) continue
    moved.push(block)
    next = next.map((item) => (item.id === block.id ? touchBlock(item, { startMinutes: gap.start, moves: (item.moves ?? 0) + 1 }, now) : item))
  }
  return { blocks: next, moved }
}

export interface PutOff {
  blocks: TimeBlock[]
  /** Where it went. */
  block: TimeBlock
}

/**
 * Not now: the activity under way (or next up) moves to the next free time after whatever follows
 * it, and the plans straight after it move up into the time it leaves. With no room left today it
 * goes to tomorrow morning.
 */
export function putOff(blocks: TimeBlock[], id: string, now = new Date()): PutOff | null {
  const block = blocks.find((item) => item.id === id)
  if (!block || !isOpenPlan(block) || isFixed(block)) return null
  const today = todayISO(now)
  const minute = snapUp(nowMinutes(now), MIN_DURATION)
  const from = block.date === today ? Math.max(block.startMinutes, Math.min(minute, endOf(block))) : block.startMinutes
  const freed = endOf(block) - from
  let next = blocks.filter((item) => item.id !== id)

  // The plans that follow on without a gap move up by the time it leaves.
  let cursor = endOf(block)
  let firstEnd: number | null = null
  const chain = next
    .filter((item) => item.date === block.date && item.startMinutes >= cursor)
    .sort((a, b) => a.startMinutes - b.startMinutes)
  for (const item of chain) {
    if (item.startMinutes !== cursor || !isOpenPlan(item) || isFixed(item)) break
    cursor = endOf(item)
    const moved = touchBlock(item, { startMinutes: item.startMinutes - freed }, now)
    firstEnd ??= endOf(moved)
    next = next.map((entry) => (entry.id === item.id ? moved : entry))
  }

  // It goes after the next thing, or half an hour on if nothing follows.
  const after = firstEnd ?? from + 30
  const gap = freeGaps(next, block.date, after, DAY_MINUTES).find((slot) => slot.end - slot.start >= block.durationMinutes)
  if (gap) {
    const placed = touchBlock(block, { startMinutes: gap.start, moves: (block.moves ?? 0) + 1 }, now)
    return { blocks: [...next, placed], block: placed }
  }
  const tomorrow = addDaysISO(block.date, 1)
  const morning = freeGaps(next, tomorrow, DAY_START, DAY_MINUTES).find((slot) => slot.end - slot.start >= block.durationMinutes)
  const placed = touchBlock(block, { date: tomorrow, startMinutes: morning?.start ?? DAY_START, moves: (block.moves ?? 0) + 1 }, now)
  return { blocks: [...makeRoom(next, placed, now).blocks, placed], block: placed }
}

/** An item's unfinished planned slots (its own, or its steps'), earliest first. */
export function liveSlots(blocks: TimeBlock[], plan: PlanItem[], id: string): TimeBlock[] {
  const ids = new Set(subtreeIds(plan, id))
  const repeating = new Set(plan.filter((item) => item.repeat && ids.has(item.id)).map((item) => item.id))
  const seen = new Set<string>()
  return (
    blocks
      .filter((block) => block.planItemId && ids.has(block.planItemId) && isOpenPlan(block))
      .sort((a, b) => a.date.localeCompare(b.date) || a.startMinutes - b.startMinutes)
      // Moving something that repeats moves only its next one; the others keep their days.
      .filter((block) => {
        if (!repeating.has(block.planItemId!)) return true
        if (seen.has(block.planItemId!)) return false
        seen.add(block.planItemId!)
        return true
      })
  )
}

/**
 * Move an item's unfinished slots together, keeping their spacing, so the first starts at the time
 * given; with no time, at the next free time that day. Null when none of it is on the calendar.
 */
export function moveItemSlots(
  blocks: TimeBlock[],
  plan: PlanItem[],
  id: string,
  date: string,
  startMinutes: number | undefined,
  now = new Date(),
): TimeBlock[] | null {
  const live = liveSlots(blocks, plan, id)
  if (live.length === 0) return null
  const moving = new Set(live.map((block) => block.id))
  let next = blocks.filter((block) => !moving.has(block.id))
  const span = live[live.length - 1].startMinutes + live[live.length - 1].durationMinutes - live[0].startMinutes
  const start =
    startMinutes ??
    freeGaps(next, date, planningStart(date, now), DAY_MINUTES).find((gap) => gap.end - gap.start >= Math.min(span, DAY_MINUTES))?.start ??
    planningStart(date, now)
  // They move together, keeping their spacing: near midnight the whole lot stops, not each one by itself.
  const latest = Math.max(...live.map(endOf))
  const earliest = Math.min(...live.map((block) => block.startMinutes))
  const delta = Math.max(-earliest, Math.min(DAY_MINUTES - latest, start - live[0].startMinutes))
  for (const block of live) {
    const moved = touchBlock(block, {
      date,
      startMinutes: Math.max(0, Math.min(DAY_MINUTES - block.durationMinutes, block.startMinutes + delta)),
      status: 'open',
    }, now)
    next = [...makeRoom(next, moved, now).blocks, moved]
  }
  return next
}

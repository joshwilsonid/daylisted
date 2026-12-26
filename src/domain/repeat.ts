import { createBlock, isUnfinishedPlan, touchBlock } from './blocks'
import { fitIn } from './makeRoom'
import { DAY_END, freeGaps, planningStart } from './scheduling'
import { nextSlot } from './suggest'
import { firstOccurrence, nextOccurrenceAfter, normalizeRecurrence, occursOn, timesPerDay, type Recurrence } from './tasks'
import { addDaysISO, nowMinutes, parseISODate, todayISO } from './time'
import { DAY_MINUTES, type PlanItem, type TimeBlock } from './types'

/** How far ahead repeats are put on the calendar, so the week view and planning can see them. */
export const REPEAT_DAYS_AHEAD = 13

const occupies = (block: TimeBlock) => block.status !== 'skipped'

/** Filled in by the rule and not used since, so a new rule can replace it. One with something written about it stays. */
const isUntouched = (block: TimeBlock) => Boolean(block.repeated) && block.status === 'open' && !block.improve?.trim()

/** The usual waking hours that several times a day are spread over. */
const DAY_FROM = 9 * 60
const DAY_TO = 20 * 60

/** Start times for doing something `count` times a day: spread evenly over the day, one of them at `start`. */
export function spreadTimes(start: number, count: number): number[] {
  if (count <= 1) return [start]
  const from = Math.min(start, DAY_FROM)
  const to = Math.max(start, DAY_TO)
  const times = Array.from({ length: count }, (_, index) => Math.round((from + ((to - from) * index) / (count - 1)) / 5) * 5)
  times[nearest(times, start)] = start
  return times.sort((a, b) => a - b)
}

/** Which of `times` is closest to a time. */
function nearest(times: number[], to: number): number {
  return times.reduce((best, time, index) => (Math.abs(time - to) < Math.abs(times[best] - to) ? index : best), 0)
}

/** Whether ticking off `finished` also settles `other`: a later piece of the same thing. Another day's or another time's repeat is its own. */
export function isSameSession(plan: PlanItem[], finished: TimeBlock, other: TimeBlock): boolean {
  if (!finished.planItemId || other.planItemId !== finished.planItemId) return false
  if (!plan.some((item) => item.id === finished.planItemId && item.repeat)) return true
  return other.date === finished.date && !other.repeated
}

/** How far along something that repeats is: today, and this week from Monday to Sunday. */
export function repeatProgress(blocks: TimeBlock[], item: PlanItem, today: string): { day: { done: number; of: number }; week: { done: number; of: number } } {
  const { rule, startDate } = item.repeat!
  const monday = addDaysISO(today, -((parseISODate(today).getDay() + 6) % 7))
  const dates = Array.from({ length: 7 }, (_, index) => addDaysISO(monday, index))
  const on = (date: string) => {
    const own = blocks.filter((block) => block.planItemId === item.id && block.date === date && block.status !== 'skipped')
    const done = own.filter((block) => block.status === 'done').length
    // Up to the day the rule began, only what was on the calendar counts: times already gone by weren't asked for.
    const meant = date <= startDate ? own.length : occursOn(rule, startDate, date) ? timesPerDay(rule) : 0
    return { done, of: Math.max(done, meant) }
  }
  const week = dates.map(on)
  return { day: on(today), week: { done: week.reduce((sum, day) => sum + day.done, 0), of: week.reduce((sum, day) => sum + day.of, 0) } }
}

/** The first start at or after `start` on `date` where `duration` fits without overlapping anything. */
function freeStart(blocks: TimeBlock[], date: string, start: number, duration: number): number {
  const day = blocks.filter((block) => block.date === date && occupies(block)).sort((a, b) => a.startMinutes - b.startMinutes)
  let at = start
  for (const block of day) {
    if (block.startMinutes >= at + duration) break
    if (block.startMinutes + block.durationMinutes > at) at = block.startMinutes + block.durationMinutes
  }
  return at + duration <= DAY_MINUTES ? at : start
}

/**
 * Keep repeating activities filled in on the calendar up to two weeks ahead. Each repeat copies the
 * time and length of its most recent one, moving later that day if something is already there.
 * A repeat that was deleted stays deleted: days already filled are never filled again. An activity
 * with nothing left on the calendar stops repeating. One done several times a day gets each of its times;
 * any it already has that day stands in for the closest, and today's that have gone by are left out.
 */
export function fillRepeats(
  blocks: TimeBlock[],
  plan: PlanItem[],
  today = todayISO(),
  now = new Date(),
): { blocks: TimeBlock[]; plan: PlanItem[]; changed: boolean } {
  const until = addDaysISO(today, REPEAT_DAYS_AHEAD)
  let changed = false
  let nextBlocks = blocks
  const nextPlan = plan.map((item) => {
    if (!item.repeat) return item
    const own = nextBlocks.filter((block) => block.planItemId === item.id && occupies(block))
    if (own.length === 0) {
      changed = true
      return { ...item, repeat: undefined }
    }
    if (item.repeat.filledThrough >= until) return item
    const template = own.reduce((latest, block) => (block.date > latest.date ? block : latest))
    const added: TimeBlock[] = []
    for (let date = addDaysISO(item.repeat.filledThrough, 1); date <= until; date = addDaysISO(date, 1)) {
      if (!occursOn(item.repeat.rule, item.repeat.startDate, date)) continue
      const left = item.repeat.rule.times ? [...item.repeat.rule.times] : [template.startMinutes]
      for (const block of own.filter((entry) => entry.date === date)) if (left.length) left.splice(nearest(left, block.startMinutes), 1)
      for (const time of left) {
        if (date === todayISO(now) && item.repeat.rule.times && time < nowMinutes(now)) continue
        // A fixed one keeps its time every day; anything provisional there goes around it.
        const start = template.fixed ? time : freeStart([...nextBlocks, ...added], date, time, template.durationMinutes)
        added.push({
          ...createBlock({
            date,
            track: 'planned',
            title: item.title,
            startMinutes: start,
            durationMinutes: template.durationMinutes,
            status: 'open',
            planItemId: item.id,
            source: 'manual',
            fixed: template.fixed,
            exact: true,
          }),
          repeated: true,
        })
      }
    }
    nextBlocks = [...nextBlocks, ...added]
    changed = true
    return { ...item, repeat: { ...item.repeat, filledThrough: until } }
  })
  return changed ? { blocks: nextBlocks, plan: nextPlan, changed } : { blocks, plan, changed }
}

/**
 * Set or clear an activity's repeat rule, counting from `fromDate` (the day of the one being edited).
 * Repeats already filled in after that day that are still untouched go, and are filled in again by the new rule.
 * Several times a day without times given are spread around the one it has.
 */
export function setRepeat(
  blocks: TimeBlock[],
  plan: PlanItem[],
  itemId: string,
  rule: Recurrence | null,
  fromDate: string,
  now = new Date(),
): { blocks: TimeBlock[]; plan: PlanItem[] } {
  const own = blocks
    .filter((block) => block.planItemId === itemId && isUnfinishedPlan(block) && block.date >= fromDate)
    .sort((a, b) => a.date.localeCompare(b.date) || a.startMinutes - b.startMinutes)
  const today = todayISO(now)
  const minute = nowMinutes(now)
  // The one it's set from: that day's next one, or its only one.
  const onDay = own.filter((block) => block.date === fromDate)
  const anchor = onDay.find((block) => block.date > today || block.startMinutes + block.durationMinutes > minute) ?? onDay[0]
  let nextBlocks = blocks.filter(
    (block) =>
      !(block.planItemId === itemId && isUntouched(block) && (block.date > fromDate || (block.date === fromDate && anchor && block.id !== anchor.id))),
  )
  let set = rule ? normalizeRecurrence(rule, fromDate) : null
  if (set?.perDay && !set.times) set = normalizeRecurrence({ ...set, times: spreadTimes((anchor ?? own[0])?.startMinutes ?? DAY_FROM, set.perDay) }, fromDate)
  if (set?.times && anchor) {
    // Its times were changed: this one goes to the closest, unless it's under way or that has gone by.
    const time = set.times[nearest(set.times, anchor.startMinutes)]
    const ahead = anchor.date > today || (anchor.date === today && anchor.startMinutes > minute && time > minute)
    if (ahead && time !== anchor.startMinutes) {
      nextBlocks = fitIn(nextBlocks.map((block) => (block.id === anchor.id ? touchBlock(block, { startMinutes: time }, now) : block)), anchor.id, now)
    }
  }
  // All of them count as repeats then, this one too, so each is ticked by itself.
  if (set?.times && anchor) nextBlocks = nextBlocks.map((block) => (block.id === anchor.id ? { ...block, repeated: true } : block))
  // With several times a day, the rest of that day still has to be filled in.
  const filledThrough = set?.times ? addDaysISO(fromDate, -1) : fromDate
  const nextPlan = plan.map((item) =>
    item.id === itemId
      ? { ...item, repeat: set ? { rule: set, startDate: fromDate, filledThrough } : undefined }
      : item,
  )
  return { blocks: nextBlocks, plan: nextPlan }
}

/**
 * Start repeating something that has no time yet: its first one goes in the first free time on a day
 * the rule covers, from now on, and the rest follow at that time.
 */
export function startRepeat(
  blocks: TimeBlock[],
  plan: PlanItem[],
  itemId: string,
  rule: Recurrence,
  now = new Date(),
  /** The rule counts from this day. */
  from = todayISO(now),
): { blocks: TimeBlock[]; plan: PlanItem[]; first: TimeBlock } | null {
  const item = plan.find((entry) => entry.id === itemId)
  if (!item) return null
  let date = firstOccurrence(rule, from)
  for (let tries = 0; tries < 31; tries += 1) {
    const gap = freeGaps(blocks, date, planningStart(date, now), DAY_END).find((slot) => slot.end - slot.start >= item.durationMinutes)
    if (gap) {
      const first = createBlock(
        { date, track: 'planned', title: item.title, startMinutes: gap.start, durationMinutes: item.durationMinutes, planItemId: item.id, exact: true },
        now,
      )
      return { ...setRepeat([...blocks, first], plan, itemId, rule, date, now), first }
    }
    date = nextOccurrenceAfter(rule, from, date)
  }
  return null
}

/**
 * Make an existing activity repeat from a chosen day and time. The slot it has moves there if need be
 * (one already under way stays, and the repeats follow it); without a slot it gets one. No time given:
 * it keeps the one it has, or takes the first free time. Null when nothing is free.
 */
export function repeatFrom(
  blocks: TimeBlock[],
  plan: PlanItem[],
  itemId: string,
  rule: Recurrence,
  startDate: string,
  time?: number,
  now = new Date(),
): { blocks: TimeBlock[]; plan: PlanItem[]; first: TimeBlock } | null {
  const item = plan.find((entry) => entry.id === itemId)
  if (!item) return null
  const today = todayISO(now)
  const minute = nowMinutes(now)
  const from = startDate < today ? today : startDate
  const next = nextSlot(blocks, itemId, today, minute)
  const start = time ?? next?.startMinutes
  if (start === undefined) return startRepeat(blocks, plan, itemId, rule, now, from)
  let date = firstOccurrence(rule, from)
  // Already where it should be, even if it's under way.
  if (next && next.date === date && next.startMinutes === start) return { ...setRepeat(blocks, plan, itemId, rule, date, now), first: next }
  if (date === today && start < minute) date = nextOccurrenceAfter(rule, from, date)
  const underWay = next?.date === today && next.startMinutes <= minute
  const first =
    next && !underWay
      ? touchBlock(next, { date, startMinutes: start }, now)
      : createBlock({ date, track: 'planned', title: item.title, startMinutes: start, durationMinutes: next?.durationMinutes ?? item.durationMinutes, planItemId: itemId, exact: true }, now)
  const placed = fitIn([...blocks.filter((block) => block.id !== first.id), first], first.id, now)
  return { ...setRepeat(placed, plan, itemId, rule, date, now), first }
}

/**
 * Change the days something repeats on, from its next one (on `fromDate`). If the new rule leaves that
 * day out, the next one moves to the first day the rule does cover.
 */
export function changeRepeatDays(
  blocks: TimeBlock[],
  plan: PlanItem[],
  itemId: string,
  rule: Recurrence,
  fromDate: string,
  now = new Date(),
): { blocks: TimeBlock[]; plan: PlanItem[] } {
  const date = firstOccurrence(rule, fromDate)
  const set = setRepeat(blocks, plan, itemId, rule, date, now)
  if (date === fromDate) return set
  const next = blocks.find((block) => block.planItemId === itemId && block.date === fromDate && isUnfinishedPlan(block))
  if (!next) return set
  // Everything after the old day was the old rule's.
  const kept = set.blocks.filter(
    (block) => block.id === next.id || !(block.planItemId === itemId && isUntouched(block) && block.date >= fromDate),
  )
  return { blocks: fitIn(kept.map((block) => (block.id === next.id ? touchBlock(block, { date }, now) : block)), next.id, now), plan: set.plan }
}

/**
 * Change the time or length of a repeating activity from its next one on. One already under way or
 * finished stays as it was, and so does today's when the new time has already gone by.
 */
export function changeRepeats(
  blocks: TimeBlock[],
  plan: PlanItem[],
  itemId: string,
  patch: { startMinutes?: number; durationMinutes?: number },
  now = new Date(),
): { blocks: TimeBlock[]; plan: PlanItem[] } {
  const today = todayISO(now)
  const minute = nowMinutes(now)
  const next = blocks
    .filter(
      (block) =>
        block.planItemId === itemId &&
        isUnfinishedPlan(block) &&
        (block.date > today || (block.date === today && block.startMinutes > minute && (patch.startMinutes ?? block.startMinutes) > minute)),
    )
    .sort((a, b) => a.date.localeCompare(b.date) || a.startMinutes - b.startMinutes)[0]
  if (!next) return { blocks, plan }
  const kept = blocks
    .filter((block) => !(block.planItemId === itemId && isUntouched(block) && block.date > next.date))
    .map((block) =>
      block.id === next.id
        ? touchBlock(block, patch, now)
        : // The rest of that day's take the new length too.
          patch.durationMinutes && block.planItemId === itemId && block.repeated && block.status === 'open' && block.date === next.date && block.startMinutes > next.startMinutes
          ? touchBlock(block, { durationMinutes: patch.durationMinutes }, now)
          : block,
    )
  return {
    blocks: fitIn(kept, next.id, now),
    // The rule still counts from the day it always did; the days after this one are filled in again.
    plan: plan.map((item) =>
      item.id === itemId
        ? {
            ...item,
            durationMinutes: patch.durationMinutes ?? item.durationMinutes,
            repeat: item.repeat ? { ...item.repeat, filledThrough: next.date } : undefined,
          }
        : item,
    ),
  }
}

import { createBlock, isUnfinishedPlan, touchBlock } from './blocks'
import { fitIn } from './makeRoom'
import { DAY_END, freeGaps, planningStart } from './scheduling'
import { firstOccurrence, nextOccurrenceAfter, normalizeRecurrence, occursOn, type Recurrence } from './tasks'
import { addDaysISO, nowMinutes, todayISO } from './time'
import { DAY_MINUTES, type PlanItem, type TimeBlock } from './types'

/** How far ahead repeats are put on the calendar, so the week view and planning can see them. */
export const REPEAT_DAYS_AHEAD = 13

const occupies = (block: TimeBlock) => block.status !== 'skipped'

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
 * with nothing left on the calendar stops repeating.
 */
export function fillRepeats(
  blocks: TimeBlock[],
  plan: PlanItem[],
  today = todayISO(),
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
      if (own.some((block) => block.date === date)) continue
      // A fixed one keeps its time every day; anything provisional there goes around it.
      const start = template.fixed
        ? template.startMinutes
        : freeStart([...nextBlocks, ...added], date, template.startMinutes, template.durationMinutes)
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
    nextBlocks = [...nextBlocks, ...added]
    changed = true
    return { ...item, repeat: { ...item.repeat, filledThrough: until } }
  })
  return changed ? { blocks: nextBlocks, plan: nextPlan, changed } : { blocks, plan, changed }
}

/**
 * Set or clear an activity's repeat rule, counting from `fromDate` (the day of the one being edited).
 * Repeats already filled in after that day that are still untouched go, and are filled in again by the new rule.
 */
export function setRepeat(
  blocks: TimeBlock[],
  plan: PlanItem[],
  itemId: string,
  rule: Recurrence | null,
  fromDate: string,
): { blocks: TimeBlock[]; plan: PlanItem[] } {
  const nextBlocks = blocks.filter(
    (block) => !(block.planItemId === itemId && block.repeated && block.status === 'open' && block.date > fromDate),
  )
  const nextPlan = plan.map((item) =>
    item.id === itemId
      ? { ...item, repeat: rule ? { rule: normalizeRecurrence(rule, fromDate), startDate: fromDate, filledThrough: fromDate } : undefined }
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
): { blocks: TimeBlock[]; plan: PlanItem[]; first: TimeBlock } | null {
  const item = plan.find((entry) => entry.id === itemId)
  if (!item) return null
  const today = todayISO(now)
  let date = firstOccurrence(rule, today)
  for (let tries = 0; tries < 31; tries += 1) {
    const gap = freeGaps(blocks, date, planningStart(date, now), DAY_END).find((slot) => slot.end - slot.start >= item.durationMinutes)
    if (gap) {
      const first = createBlock(
        { date, track: 'planned', title: item.title, startMinutes: gap.start, durationMinutes: item.durationMinutes, planItemId: item.id, exact: true },
        now,
      )
      return { ...setRepeat([...blocks, first], plan, itemId, rule, date), first }
    }
    date = nextOccurrenceAfter(rule, today, date)
  }
  return null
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
  const set = setRepeat(blocks, plan, itemId, rule, date)
  if (date === fromDate) return set
  const next = blocks.find((block) => block.planItemId === itemId && block.date === fromDate && isUnfinishedPlan(block))
  if (!next) return set
  // Everything after the old day was the old rule's.
  const kept = set.blocks.filter(
    (block) => block.id === next.id || !(block.planItemId === itemId && block.repeated && block.status === 'open' && block.date > fromDate),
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
    .filter((block) => !(block.planItemId === itemId && block.repeated && block.status === 'open' && block.date > next.date))
    .map((block) => (block.id === next.id ? touchBlock(block, patch, now) : block))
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

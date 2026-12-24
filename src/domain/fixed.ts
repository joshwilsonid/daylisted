import { createBlock, isFixed, isUnfinishedPlan, touchBlock } from './blocks'
import { fitIn } from './makeRoom'
import { childrenOf, leavesOf, predecessorsOf, waitingOn } from './plan'
import { DAY_START, freeGaps } from './scheduling'
import { addDaysISO, nowMinutes, snapUp, todayISO } from './time'
import { DAY_MINUTES, MIN_DURATION, type AppData, type PlanItem, type TimeBlock } from './types'

/** How long before a fixed activity its reminder comes. */
export const REMINDER_LEAD = 10

const endOf = (block: TimeBlock) => block.startMinutes + block.durationMinutes

/** Things other people set the time of. Getting ready for one ("book dentist", "meeting notes") doesn't count. */
const FIXED_TITLE = /\b(appointment|appt|dentist|doctor|doctor['’]s|gp|optician|interview|meeting|flight|train to|exam|wedding|funeral|reservation|webinar)\b/i
const ABOUT_IT =
  /^\W*(book|rebook|prepare|prep|plan|schedule|arrange|organi[sz]e|find|buy|pack|research|write|email|call|ring|message|send|cancel|review|study|revise|get ready|follow up)\b|\b(notes|prep|agenda|follow-?up|gift|outfit)\b/i

/** Whether a title says its time is fixed: an appointment, a meeting, a flight. */
export function looksFixed(title: string): boolean {
  return FIXED_TITLE.test(title) && !ABOUT_IT.test(title)
}

/** The first free time that fits a length, from a time on a day, or on a later morning. */
function firstFree(blocks: TimeBlock[], date: string, from: number, duration: number): { date: string; startMinutes: number } | null {
  for (let day = 0; day < 14; day += 1) {
    const on = addDaysISO(date, day)
    const gap = freeGaps(blocks, on, day === 0 ? from : DAY_START, DAY_MINUTES).find((slot) => slot.end - slot.start >= duration)
    if (gap) return { date: on, startMinutes: gap.start }
  }
  return null
}

/**
 * Provisional plans go around fixed ones. One that runs into a fixed activity stops there and
 * carries on after it; one that would start during it starts after it. Later plans make room.
 */
export function clearFixed(blocks: TimeBlock[], now = new Date()): TimeBlock[] {
  if (!blocks.some(isFixed)) return blocks
  const today = todayISO(now)
  const minute = nowMinutes(now)
  const live = (block: TimeBlock) => isUnfinishedPlan(block) && (block.date > today || (block.date === today && endOf(block) > minute))
  let next = blocks
  // Everything only ever moves later, so this settles; the limit is a safety net.
  for (let round = 0; round < 200; round += 1) {
    const anchors = next.filter((block) => isFixed(block) && live(block)).sort((a, b) => a.startMinutes - b.startMinutes)
    let anchor: TimeBlock | undefined
    // Earliest first, so what follows is only moved once.
    const inOrder = [...next].sort((x, y) => x.date.localeCompare(y.date) || x.startMinutes - y.startMinutes)
    const clash = inOrder.find((block) => {
      if (isFixed(block) || !live(block)) return false
      anchor = anchors.find((fixed) => fixed.date === block.date && block.startMinutes < endOf(fixed) && fixed.startMinutes < endOf(block))
      return anchor !== undefined
    })
    if (!clash || !anchor) return next
    const resume = endOf(anchor)
    // Anything else starting during it waits for its end too, so it's pushed along whole, not cut up.
    const { date, startMinutes: from } = anchor
    next = next.map((block) =>
      block.id !== clash.id && !isFixed(block) && live(block) && block.date === date && block.startMinutes >= from && block.startMinutes < resume && resume + block.durationMinutes <= DAY_MINUTES
        ? touchBlock(block, { startMinutes: resume }, now)
        : block,
    )
    const before = anchor.startMinutes - clash.startMinutes
    const splits = before >= MIN_DURATION
    const rest = Math.max(MIN_DURATION, splits ? clash.durationMinutes - before : clash.durationMinutes)
    // Straight after it, or the next morning when the day has no room left.
    const place =
      resume + rest <= DAY_MINUTES
        ? { date: clash.date, startMinutes: resume }
        : (firstFree(next.filter((block) => block.id !== clash.id), addDaysISO(clash.date, 1), DAY_START, rest) ?? {
            date: addDaysISO(clash.date, 1),
            startMinutes: DAY_START,
          })
    if (!splits) {
      next = next.map((block) => (block.id === clash.id ? touchBlock(block, place, now) : block))
      next = fitIn(next, clash.id, now)
      continue
    }
    // The part before it is done if its time has already gone by.
    const first = touchBlock(
      clash,
      { durationMinutes: before, status: clash.date === today && anchor.startMinutes <= minute ? 'done' : clash.status },
      now,
    )
    const second = createBlock(
      {
        ...place,
        track: clash.track,
        title: clash.title,
        durationMinutes: rest,
        status: 'open',
        planItemId: clash.planItemId,
        notes: clash.notes,
        source: clash.source,
        fixed: clash.fixed,
        exact: true,
      },
      now,
    )
    next = fitIn([...next.map((block) => (block.id === clash.id ? first : block)), second], second.id, now)
  }
  return next
}

/**
 * In an ordered list a step can't start before the ones above it end. Any provisional one that
 * would moves back to straight after them. Fixed ones stay where they are.
 */
export function keepOrder(blocks: TimeBlock[], plan: PlanItem[], now = new Date()): TimeBlock[] {
  if (!plan.some((item) => item.ordered)) return blocks
  const today = todayISO(now)
  const minute = nowMinutes(now)
  const ahead = (block: TimeBlock) => isUnfinishedPlan(block) && (block.date > today || (block.date === today && endOf(block) > minute))
  let next = blocks
  // In Plan order, so each step sees where the ones above it ended up.
  for (const leaf of childrenOf(plan, null).flatMap((root) => leavesOf(plan, root.id))) {
    if (leaf.repeat) continue
    const earlier = new Set(predecessorsOf(plan, leaf.id).map((item) => item.id))
    if (earlier.size === 0) continue
    const last = next
      .filter((block) => block.planItemId && earlier.has(block.planItemId) && ahead(block))
      .sort((a, b) => a.date.localeCompare(b.date) || endOf(a) - endOf(b))
      .at(-1)
    if (!last) continue
    const own = next
      .filter((block) => block.planItemId === leaf.id && ahead(block) && !isFixed(block))
      .sort((a, b) => a.date.localeCompare(b.date) || a.startMinutes - b.startMinutes)
    const [first, ...pieces] = own
    if (!first || first.date > last.date || (first.date === last.date && first.startMinutes >= endOf(last))) continue
    // It moves back whole: pieces it was split into join up again, and later plans make room.
    const gone = new Set(pieces.map((block) => block.id))
    const durationMinutes = own.reduce((sum, block) => sum + block.durationMinutes, 0)
    next = next.filter((block) => !gone.has(block.id))
    const start = snapUp(endOf(last), MIN_DURATION)
    const place =
      start + durationMinutes <= DAY_MINUTES
        ? { date: last.date, startMinutes: start }
        : firstFree(next.filter((block) => block.id !== first.id), addDaysISO(last.date, 1), DAY_START, durationMinutes)
    if (!place) continue
    next = next.map((block) => (block.id === first.id ? touchBlock(block, { ...place, durationMinutes }, now) : block))
    next = fitIn(next, first.id, now)
  }
  return next
}

/**
 * Put a moved activity back in where it was dropped, as fitIn does. Dropped before a step it has to
 * follow, or during something fixed, it goes straight to the end of that, disturbing nothing on the way.
 */
export function dropIn(blocks: TimeBlock[], plan: PlanItem[], id: string, now = new Date()): TimeBlock[] {
  const dropped = blocks.find((block) => block.id === id)
  if (!dropped || !isUnfinishedPlan(dropped) || isFixed(dropped)) return fitIn(blocks, id, now)
  const today = todayISO(now)
  const minute = nowMinutes(now)
  const ahead = (block: TimeBlock) => isUnfinishedPlan(block) && (block.date > today || (block.date === today && endOf(block) > minute))
  if (!ahead(dropped)) return fitIn(blocks, id, now)
  let { date, startMinutes } = dropped
  const earlier = new Set(dropped.planItemId ? predecessorsOf(plan, dropped.planItemId).map((item) => item.id) : [])
  for (const block of blocks) {
    if (!block.planItemId || !earlier.has(block.planItemId) || !ahead(block)) continue
    if (block.date > date || (block.date === date && endOf(block) > startMinutes)) {
      date = block.date
      startMinutes = snapUp(endOf(block), MIN_DURATION)
    }
  }
  for (const block of blocks.filter((item) => isFixed(item) && item.date === date).sort((a, b) => a.startMinutes - b.startMinutes)) {
    if (block.startMinutes <= startMinutes && startMinutes < endOf(block)) startMinutes = endOf(block)
  }
  // No room left that day: settling the schedule finds it a place.
  if (startMinutes + dropped.durationMinutes > DAY_MINUTES) return fitIn(blocks, id, now)
  if (date === dropped.date && startMinutes === dropped.startMinutes) return fitIn(blocks, id, now)
  return fitIn(blocks.map((block) => (block.id === id ? touchBlock(block, { date, startMinutes }, now) : block)), id, now)
}

/**
 * Settle the calendar after a change: appointments and the like become fixed by their title (unless
 * you've said otherwise), provisional plans go around fixed ones, and ordered steps stay in order.
 * Returns the same object when nothing had to move.
 */
export function settleSchedule(data: AppData, now = new Date()): AppData {
  const plan = data.plan ?? []
  const today = todayISO(now)
  const minute = nowMinutes(now)
  const byTitle = (block: TimeBlock) =>
    block.fixed === undefined &&
    isUnfinishedPlan(block) &&
    (block.date > today || (block.date === today && block.startMinutes > minute)) &&
    looksFixed(block.title) &&
    !(block.planItemId && waitingOn(plan, data.blocks, block.planItemId))
  let blocks = data.blocks.some(byTitle) ? data.blocks.map((block) => (byTitle(block) ? { ...block, fixed: true } : block)) : data.blocks
  // Moving something back can land it on something fixed, and going around that can upset the order.
  for (let round = 0; round < 5; round += 1) {
    const settled = keepOrder(clearFixed(blocks, now), plan, now)
    if (settled === blocks) break
    blocks = settled
  }
  return blocks === data.blocks ? data : { ...data, blocks }
}

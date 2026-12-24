import { createBlock, isFixed, isUnfinishedPlan, touchBlock } from './blocks'
import { carryOver, fitIn } from './makeRoom'
import { nowMinutes, todayISO } from './time'
import { DAY_MINUTES, MIN_DURATION, type TimeBlock } from './types'

export interface SettledMove {
  /** The event at its new time, back to Planned. */
  moved: TimeBlock
  /** The part already spent, kept where it was and marked done; null when there was none. */
  done: TimeBlock | null
}

/**
 * Moving an unfinished event to a later time is a new plan, so it goes back to Planned (red).
 * If it was running when it was moved, the time already spent on it stays where it was as a
 * done (green) event, and only the rest moves. No questions asked: the clock says what happened.
 */
export function settleMove(before: TimeBlock, after: TimeBlock, now = new Date()): SettledMove {
  const unchanged = { moved: after, done: null }
  if (before.track !== 'planned') return unchanged
  if (before.status !== 'open' && before.status !== 'in_progress') return unchanged
  if (after.date === before.date && after.startMinutes === before.startMinutes) return unchanged

  const today = todayISO(now)
  const minute = nowMinutes(now)
  const toFuture = after.date > today || (after.date === today && after.startMinutes >= minute)
  if (!toFuture) return unchanged

  const wasRunning =
    before.date === today && before.startMinutes <= minute && minute < before.startMinutes + before.durationMinutes
  const spent = wasRunning ? Math.floor((minute - before.startMinutes) / 5) * 5 : 0

  if (spent >= MIN_DURATION && spent < before.durationMinutes) {
    const done = createBlock(
      {
        date: before.date,
        track: 'planned',
        title: before.title,
        startMinutes: before.startMinutes,
        durationMinutes: spent,
        status: 'done',
        source: before.source,
        planItemId: before.planItemId,
        exact: true,
      },
      now,
    )
    const rest = Math.max(MIN_DURATION, before.durationMinutes - spent)
    return { moved: touchBlock(after, { status: 'open', durationMinutes: rest }, now), done }
  }

  return { moved: after.status === 'open' ? after : touchBlock(after, { status: 'open' }, now), done: null }
}

/**
 * Ticking off an event while the clock is inside it means it finished early: cut it off at now
 * (never shorter than the minimum length) and mark it done. Returns null when it isn't running.
 */
export function finishAtNow(block: TimeBlock, now = new Date()): TimeBlock | null {
  if (block.track !== 'planned' || block.status === 'done' || block.status === 'skipped') return null
  const minute = nowMinutes(now)
  const end = block.startMinutes + block.durationMinutes
  if (block.date !== todayISO(now) || block.startMinutes > minute || minute >= end) return null
  const spent = Math.max(MIN_DURATION, minute - block.startMinutes)
  return touchBlock(
    block,
    {
      status: 'done',
      durationMinutes: Math.min(spent, block.durationMinutes),
      finishedEarly: { durationMinutes: block.durationMinutes, removed: [] },
    },
    now,
  )
}

/**
 * Untick something that was finished early: it gets its planned length back, its later pieces
 * return, and whatever was started in the freed time is undone. Everything else is untouched.
 */
export function restoreFinished(blocks: TimeBlock[], id: string, now = new Date()): TimeBlock[] {
  const block = blocks.find((item) => item.id === id)
  if (!block) return blocks
  const early = block.finishedEarly
  const restored = touchBlock(block, { status: 'open', durationMinutes: early?.durationMinutes ?? block.durationMinutes, finishedEarly: undefined }, now)
  let next = blocks.map((item) => (item.id === id ? restored : item))
  if (!early) return next
  // What was started in the freed time goes, unless it has since been finished.
  if (early.started) next = next.filter((item) => item.id !== early.started || item.status === 'done')
  if (early.moved) {
    const moved = early.moved
    next = next.map((item) =>
      item.id === moved.id && item.status !== 'done' ? touchBlock(item, { date: moved.date, startMinutes: moved.startMinutes }, now) : item,
    )
  }
  const back = early.removed.filter((piece) => !next.some((item) => item.id === piece.id))
  next = [...next, ...back]
  // Back in their places: plans that have moved in since are split around them or moved along.
  // Finished history is never rewritten.
  const finished = next.filter((item) => item.status === 'done' && item.id !== id)
  let open = next.filter((item) => item.status !== 'done' || item.id === id)
  for (const piece of [restored, ...back]) open = fitIn(open, piece.id, now)
  return [...finished, ...open]
}

/** How long after its end an unticked activity still counts as running over, not missed. */
export const OVERRUN_GRACE = 15

/**
 * Not ticked when its time is up: you're probably still on it. It gets another 5 minutes, again
 * and again until it's ticked, and later plans move along to make room (one thing at a time).
 * It stops at the next fixed activity, which starts on time whatever happens.
 * For something that has just ended, or whatever was on when the app last looked (`onNow`), however
 * long ago that was: the computer slept, but you were still on it. Anything else older is missed.
 */
export function extendOverruns(blocks: TimeBlock[], now = new Date(), stopped: ReadonlySet<string> = new Set(), onNow: string | null = null): { blocks: TimeBlock[]; extended: TimeBlock[] } {
  const today = todayISO(now)
  const minute = nowMinutes(now)
  const ended = blocks.filter((block) => {
    const end = block.startMinutes + block.durationMinutes
    return (
      !stopped.has(block.id) &&
      block.date === today &&
      block.track === 'planned' &&
      (block.status === 'open' || block.status === 'in_progress') &&
      end <= minute &&
      (block.id === onNow || minute < end + OVERRUN_GRACE) &&
      end < 24 * 60
    )
  })
  // One thing at a time: what was on is what ran over, and later plans waited for it.
  const current = ended.find((block) => block.id === onNow)
  const overrun = current ? [current] : ended
  if (overrun.length === 0) return { blocks, extended: [] }
  let next = blocks
  const extended: TimeBlock[] = []
  for (const block of overrun) {
    // In 5-minute steps, until it runs past now, a fixed start, or something you did instead.
    const end = block.startMinutes + block.durationMinutes
    const wall = Math.min(
      24 * 60,
      ...next.filter((item) => item.id !== block.id && item.date === today && (isFixed(item) || item.status === 'done') && item.startMinutes >= end).map((item) => item.startMinutes),
    )
    const newEnd = Math.min(wall, end + Math.ceil((minute + 1 - end) / MIN_DURATION) * MIN_DURATION)
    if (newEnd <= end) continue
    const longer = touchBlock(
      block,
      { durationMinutes: newEnd - block.startMinutes, overrunMinutes: (block.overrunMinutes ?? 0) + newEnd - end },
      now,
    )
    extended.push(longer)
    next = next.map((item) => (item.id === block.id ? longer : item))
    // Whatever was due to start in the extra minutes starts when it ends instead; anything
    // further along makes room for it in turn.
    const bumped = next.filter(
      (item) =>
        item.id !== block.id &&
        item.date === today &&
        item.track === 'planned' &&
        !isFixed(item) &&
        (item.status === 'open' || item.status === 'in_progress') &&
        item.startMinutes >= end &&
        item.startMinutes < newEnd,
    )
    // Last first, so each one put at the front leaves them in their order.
    bumped.sort((a, b) => b.startMinutes - a.startMinutes)
    for (const item of bumped) {
      next = next.map((entry) => 
        entry.id !== item.id ? entry : newEnd + entry.durationMinutes > DAY_MINUTES ? carryOver(next, entry, now) : touchBlock(entry, { startMinutes: newEnd }, now),
      )
      next = fitIn(next, item.id, now)
    }
  }
  return { blocks: next, extended }
}

/** The unfinished plan the clock is inside, if any. */
export function activityOn(blocks: TimeBlock[], now = new Date()): TimeBlock | undefined {
  const today = todayISO(now)
  const minute = nowMinutes(now)
  return blocks
    .filter((block) => block.date === today && isUnfinishedPlan(block) && block.startMinutes <= minute && minute < block.startMinutes + block.durationMinutes)
    .sort((a, b) => a.startMinutes - b.startMinutes)
    .at(-1)
}

/** As drawn: something running over reaches exactly to now, though it's saved in 5-minute steps. */
export function drawnToNow(block: TimeBlock, today: string, minute: number): TimeBlock {
  const end = block.startMinutes + block.durationMinutes
  const over = block.overrunMinutes && block.date === today && isUnfinishedPlan(block)
  // Time you added yourself still shows in full.
  if (!over || minute < end - block.overrunMinutes! || minute >= end || end - minute > MIN_DURATION) return block
  return { ...block, durationMinutes: Math.max(MIN_DURATION, minute - block.startMinutes) }
}

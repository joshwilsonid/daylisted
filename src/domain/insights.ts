import { addDaysISO } from './time'
import type { TimeBlock } from './types'

export interface DayInsight {
  date: string
  /** Time on planned events marked done, plus time logged on the actual track. */
  doneMinutes: number
  /** Time on planned events still planned or in progress. */
  openMinutes: number
  doneCount: number
  /** Planned events that were not cancelled. */
  activeCount: number
}

export interface ActivityInsight {
  title: string
  minutes: number
  count: number
}

export interface RangeInsights {
  start: string
  end: string
  days: DayInsight[]
  doneMinutes: number
  openMinutes: number
  doneCount: number
  activeCount: number
  cancelledCount: number
  inProgressCount: number
  /** Done events as a share of planned events that were not cancelled; null when nothing was planned. */
  completionRate: number | null
  /** Days in a row, up to the end of the range, with something done. */
  streak: number
  /** What the time went on, most first. */
  topActivities: ActivityInsight[]
  /** Done time split by part of the day. */
  partsOfDay: ActivityInsight[]
}

const PARTS_OF_DAY = [
  { title: 'Morning', from: 0, to: 12 * 60 },
  { title: 'Afternoon', from: 12 * 60, to: 17 * 60 },
  { title: 'Evening', from: 17 * 60, to: 24 * 60 },
]

/**
 * Metrics for the `days` days ending on `end`. Done means a planned event ticked off, or an
 * event logged on the actual track. An actual event that copies a done plan (from before
 * ticking stopped making copies) is not counted twice.
 */
export function rangeInsights(blocks: TimeBlock[], end: string, days: number, today = end): RangeInsights {
  const start = addDaysISO(end, -(days - 1))
  const inRange = blocks.filter((block) => block.date >= start && block.date <= end)
  const donePlanIds = new Set(
    blocks.filter((block) => block.track === 'planned' && block.status === 'done').map((block) => block.id),
  )
  const isDone = (block: TimeBlock) =>
    block.track === 'planned'
      ? block.status === 'done'
      : block.status !== 'skipped' && !(block.plannedBlockId && donePlanIds.has(block.plannedBlockId))

  const byDate = new Map<string, DayInsight>()
  for (let offset = 0; offset < days; offset += 1) {
    const date = addDaysISO(start, offset)
    byDate.set(date, { date, doneMinutes: 0, openMinutes: 0, doneCount: 0, activeCount: 0 })
  }

  const activities = new Map<string, ActivityInsight>()
  const parts = PARTS_OF_DAY.map((part) => ({ title: part.title, minutes: 0, count: 0 }))
  let cancelledCount = 0
  let inProgressCount = 0

  for (const block of inRange) {
    const day = byDate.get(block.date)
    if (!day) continue
    if (block.track === 'planned') {
      if (block.status === 'skipped') cancelledCount += 1
      else day.activeCount += 1
      if (block.status === 'in_progress') inProgressCount += 1
      if (block.status === 'open' || block.status === 'in_progress') day.openMinutes += block.durationMinutes
    }
    if (!isDone(block)) continue
    day.doneMinutes += block.durationMinutes
    if (block.track === 'planned') day.doneCount += 1

    const key = block.title.trim().toLowerCase()
    const activity = activities.get(key) ?? { title: block.title.trim(), minutes: 0, count: 0 }
    activity.minutes += block.durationMinutes
    activity.count += 1
    activities.set(key, activity)

    const partIndex = PARTS_OF_DAY.findIndex((part) => block.startMinutes >= part.from && block.startMinutes < part.to)
    const part = parts[partIndex]
    if (part) {
      part.minutes += block.durationMinutes
      part.count += 1
    }
  }

  const dayList = [...byDate.values()]
  const sum = (pick: (day: DayInsight) => number) => dayList.reduce((total, day) => total + pick(day), 0)
  const doneCount = sum((day) => day.doneCount)
  const activeCount = sum((day) => day.activeCount)

  return {
    start,
    end,
    days: dayList,
    doneMinutes: sum((day) => day.doneMinutes),
    openMinutes: sum((day) => day.openMinutes),
    doneCount,
    activeCount,
    cancelledCount,
    inProgressCount,
    completionRate: activeCount === 0 ? null : doneCount / activeCount,
    streak: doneStreak(blocks, end, today, isDone),
    topActivities: [...activities.values()].sort((a, b) => b.minutes - a.minutes || a.title.localeCompare(b.title)).slice(0, 6),
    partsOfDay: parts,
  }
}

function doneStreak(blocks: TimeBlock[], end: string, today: string, isDone: (block: TimeBlock) => boolean): number {
  const doneDates = new Set(blocks.filter(isDone).map((block) => block.date))
  // Today still counts as in progress: a streak that ran to yesterday is not broken yet.
  let date = end === today && !doneDates.has(end) ? addDaysISO(end, -1) : end
  let streak = 0
  while (doneDates.has(date)) {
    streak += 1
    date = addDaysISO(date, -1)
  }
  return streak
}

/** How far back the sidebar looks for missed events. */
export const MISSED_LOOKBACK_DAYS = 14

/**
 * Planned events whose time has passed but that were never ticked off (still planned or in
 * progress), from the last `lookbackDays` days, most recent first.
 */
export function missedBlocks(
  blocks: TimeBlock[],
  today: string,
  nowMinutes: number,
  lookbackDays = MISSED_LOOKBACK_DAYS,
): TimeBlock[] {
  const earliest = addDaysISO(today, -lookbackDays)
  return blocks
    .filter(
      (block) =>
        block.track === 'planned' &&
        (block.status === 'open' || block.status === 'in_progress') &&
        block.date >= earliest &&
        (block.date < today || (block.date === today && block.startMinutes + block.durationMinutes <= nowMinutes)),
    )
    .sort((a, b) => b.date.localeCompare(a.date) || b.startMinutes - a.startMinutes)
}

/** How far ahead the Scheduled list looks. */
export const UPCOMING_DAYS = 14

/** Planned activities not done yet that haven't ended, from now to `days` ahead, soonest first. */
export function upcomingBlocks(blocks: TimeBlock[], today: string, nowMinutes: number, days = UPCOMING_DAYS): TimeBlock[] {
  const last = addDaysISO(today, days)
  return blocks
    .filter(
      (block) =>
        block.track === 'planned' &&
        (block.status === 'open' || block.status === 'in_progress') &&
        block.date <= last &&
        (block.date > today || (block.date === today && block.startMinutes + block.durationMinutes > nowMinutes)),
    )
    .sort((a, b) => a.date.localeCompare(b.date) || a.startMinutes - b.startMinutes)
}

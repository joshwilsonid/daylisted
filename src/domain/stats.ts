import { rangesOverlap } from './time'
import type { DaySummary, TimeBlock } from './types'

export function summarizeDay(blocks: TimeBlock[], date: string): DaySummary {
  const dayBlocks = blocks.filter((block) => block.date === date)
  const planned = dayBlocks.filter((block) => block.track === 'planned')
  const actual = dayBlocks.filter((block) => block.track === 'actual')
  const activePlanned = planned.filter((block) => block.status !== 'skipped')

  const plannedMinutes = activePlanned.reduce((sum, block) => sum + block.durationMinutes, 0)
  const actualMinutes = actual.reduce((sum, block) => sum + block.durationMinutes, 0)
  const doneCount = planned.filter((block) => block.status === 'done').length
  const skippedCount = planned.filter((block) => block.status === 'skipped').length
  // Not finished yet: still planned, or started.
  const openCount = planned.filter((block) => block.status === 'open' || block.status === 'in_progress').length
  const plannedCount = planned.length
  // Cancelled ones don't count against the day, as in Reflect.
  const completionRate = activePlanned.length === 0 ? 0 : doneCount / activePlanned.length

  const unplannedActualMinutes = actual
    .filter((block) => !block.plannedBlockId)
    .reduce((sum, block) => sum + block.durationMinutes, 0)

  let coveredPlanned = 0
  for (const plan of activePlanned) {
    const covered = actual.some(
      (logged) =>
        logged.plannedBlockId === plan.id ||
        rangesOverlap(plan.startMinutes, plan.durationMinutes, logged.startMinutes, logged.durationMinutes),
    )
    if (covered || plan.status === 'done') coveredPlanned += plan.durationMinutes
  }

  return {
    date,
    plannedMinutes,
    actualMinutes,
    plannedCount,
    doneCount,
    skippedCount,
    openCount,
    completionRate,
    unplannedActualMinutes,
    gapMinutes: Math.max(0, plannedMinutes - coveredPlanned),
  }
}

export function formatMinutes(total: number): string {
  const hours = Math.floor(total / 60)
  const minutes = total % 60
  if (hours === 0) return `${minutes}m`
  if (minutes === 0) return `${hours}h`
  return `${hours}h ${minutes}m`
}

export function formatRate(rate: number): string {
  return `${Math.round(rate * 100)}%`
}

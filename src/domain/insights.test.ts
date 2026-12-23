import { describe, expect, it } from 'vitest'
import { createBlock } from './blocks'
import { missedBlocks, rangeInsights, upcomingBlocks } from './insights'
import type { BlockStatus, Track } from './types'

const block = (date: string, title: string, start: number, minutes: number, status: BlockStatus, track: Track = 'planned') =>
  createBlock({ date, track, title, startMinutes: start, durationMinutes: minutes, status, exact: true })

describe('rangeInsights', () => {
  const blocks = [
    block('2026-12-20', 'Gym', 7 * 60, 60, 'done'),
    block('2026-12-21', 'Gym', 7 * 60, 60, 'done'),
    block('2026-12-21', 'Report', 14 * 60, 90, 'skipped'),
    block('2026-12-22', 'Report', 9 * 60, 120, 'done'),
    block('2026-12-22', 'Walk', 17 * 60, 30, 'open'),
    block('2026-12-22', 'Call', 15 * 60, 30, 'in_progress'),
    block('2026-12-22', 'Coffee', 15 * 60, 15, 'done', 'actual'),
  ]

  it('counts done time, completion, cancellations and open time', () => {
    const week = rangeInsights(blocks, '2026-12-22', 7)
    expect(week.days).toHaveLength(7)
    expect(week.doneMinutes).toBe(60 + 60 + 120 + 15)
    expect(week.openMinutes).toBe(30 + 30)
    expect(week.doneCount).toBe(3)
    expect(week.activeCount).toBe(5)
    expect(week.completionRate).toBeCloseTo(3 / 5)
    expect(week.cancelledCount).toBe(1)
    expect(week.inProgressCount).toBe(1)
    expect(week.streak).toBe(3)
  })

  it('ranks activities and splits done time by part of day', () => {
    const week = rangeInsights(blocks, '2026-12-22', 7)
    expect(week.topActivities.map((item) => [item.title, item.minutes])).toEqual([
      ['Gym', 120],
      ['Report', 120],
      ['Coffee', 15],
    ])
    expect(week.partsOfDay.map((part) => part.minutes)).toEqual([240, 15, 0])
  })

  it('does not count an old logged copy of a done plan twice', () => {
    const plan = block('2026-12-22', 'Lunch', 12 * 60, 45, 'done')
    const copy = { ...block('2026-12-22', 'Lunch', 12 * 60, 45, 'done', 'actual'), plannedBlockId: plan.id }
    expect(rangeInsights([plan, copy], '2026-12-22', 1).doneMinutes).toBe(45)
  })

  it('keeps a streak alive through a today with nothing done yet', () => {
    expect(rangeInsights(blocks.slice(0, 2), '2026-12-22', 7, '2026-12-22').streak).toBe(2)
    expect(rangeInsights(blocks.slice(0, 2), '2026-12-23', 7, '2026-12-22').streak).toBe(0)
  })
})

describe('missedBlocks', () => {
  it('lists unfinished planned events whose time has passed, most recent first', () => {
    const blocks = [
      block('2026-12-21', 'Old', 9 * 60, 30, 'open'),
      block('2026-12-22', 'Earlier', 9 * 60, 30, 'in_progress'),
      block('2026-12-22', 'Running now', 9 * 60 + 50, 30, 'open'),
      block('2026-12-22', 'Done', 8 * 60, 30, 'done'),
      block('2026-12-22', 'Cancelled', 8 * 60, 30, 'skipped'),
      block('2026-12-22', 'Logged', 8 * 60, 30, 'open', 'actual'),
      block('2026-12-01', 'Too old', 9 * 60, 30, 'open'),
    ]
    expect(missedBlocks(blocks, '2026-12-22', 10 * 60).map((item) => item.title)).toEqual(['Earlier', 'Old'])
  })
})

describe('upcomingBlocks', () => {
  it('lists unfinished planned activities that have not ended, soonest first', () => {
    const blocks = [
      block('2026-12-23', 'Tomorrow', 9 * 60, 30, 'open'),
      block('2026-12-22', 'Running', 9 * 60 + 50, 30, 'open'),
      block('2026-12-22', 'Ended', 8 * 60, 30, 'open'),
      block('2026-12-22', 'Later done', 15 * 60, 30, 'done'),
      block('2027-02-01', 'Far away', 9 * 60, 30, 'open'),
    ]
    expect(upcomingBlocks(blocks, '2026-12-22', 10 * 60).map((item) => item.title)).toEqual(['Running', 'Tomorrow'])
  })
})

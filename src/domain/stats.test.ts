import { describe, expect, it } from 'vitest'
import { createSampleDay } from './seed'
import { summarizeDay } from './stats'

describe('summarizeDay', () => {
  it('summarizes the sample day with planned and actual minutes', () => {
    const blocks = createSampleDay('2026-12-21')
    const summary = summarizeDay(blocks, '2026-12-21')
    expect(summary.plannedCount).toBeGreaterThan(0)
    expect(summary.actualMinutes).toBeGreaterThan(0)
    expect(summary.plannedMinutes).toBeGreaterThan(0)
    expect(summary.completionRate).toBeGreaterThan(0)
    expect(summary.unplannedActualMinutes).toBe(35)
  })

  it('counts an in-progress block as unfinished, not done or cancelled', () => {
    const blocks = createSampleDay('2026-12-21')
    const before = summarizeDay(blocks, '2026-12-21')
    const openPlan = blocks.find((block) => block.track === 'planned' && block.status === 'open')!
    const started = blocks.map((block) => (block.id === openPlan.id ? { ...block, status: 'in_progress' as const } : block))
    const after = summarizeDay(started, '2026-12-21')
    expect(after.openCount).toBe(before.openCount)
    expect(after.doneCount).toBe(before.doneCount)
    expect(after.skippedCount).toBe(before.skippedCount)
    expect(after.plannedMinutes).toBe(before.plannedMinutes)
  })
})

describe('completion', () => {
  it('leaves cancelled activities out of the day’s completion rate', () => {
    const blocks = createSampleDay('2026-12-21').filter((block) => block.track === 'planned')
    const [first, second] = blocks
    const day = blocks.map((block) =>
      block.id === first.id ? { ...block, status: 'done' as const } : block.id === second.id ? { ...block, status: 'skipped' as const } : block,
    )
    const summary = summarizeDay(day, '2026-12-21')
    const active = day.filter((block) => block.status !== 'skipped').length
    expect(summary.completionRate).toBeCloseTo(summary.doneCount / active)
  })
})

describe('short clock labels', () => {
  it('formats compact calendar times', async () => {
    const { shortClock, shortRange } = await import('./time')
    expect(shortClock(9 * 60)).toBe('9am')
    expect(shortClock(19 * 60 + 45)).toBe('7:45pm')
    expect(shortRange(8 * 60 + 30, 60)).toBe('8:30 – 9:30am')
    expect(shortRange(11 * 60, 75)).toBe('11am – 12:15pm')
  })
})

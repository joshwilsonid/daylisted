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
})

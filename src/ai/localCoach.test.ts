import { describe, expect, it } from 'vitest'
import { coachUnstickLocal, reflectionQuestionsLocal } from './localCoach'

describe('local coach', () => {
  it('breaks a writing task into a 10-minute starter', () => {
    const result = coachUnstickLocal('outline the app features', {
      date: '2026-12-21',
      nowMinutes: 15 * 60,
      snapMinutes: 10,
    })
    expect(result.starterMinutes).toBe(10)
    expect(result.starterTitle.toLowerCase()).toContain('bullet')
    expect(result.breakdown.length).toBeGreaterThanOrEqual(3)
  })

  it('returns 2-3 reflection questions', () => {
    const questions = reflectionQuestionsLocal({
      date: '2026-12-21',
      plannedMinutes: 240,
      actualMinutes: 180,
      plannedCount: 6,
      doneCount: 3,
      skippedCount: 1,
      openCount: 2,
      completionRate: 0.5,
      unplannedActualMinutes: 35,
      gapMinutes: 40,
    })
    expect(questions.length).toBeGreaterThanOrEqual(2)
    expect(questions.length).toBeLessThanOrEqual(3)
  })
})

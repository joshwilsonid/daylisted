import { describe, expect, it } from 'vitest'
import { parseNaturalLanguage } from './localParser'

const context = {
  date: '2026-12-21',
  today: '2026-12-21',
  nowMinutes: 14 * 60 + 7,
  snapMinutes: 10 as const,
}

describe('parseNaturalLanguage', () => {
  it('parses a planned 10-minute block at 3pm', () => {
    const result = parseNaturalLanguage('plan 10m outline app features at 3pm', context)
    expect(result.ok).toBe(true)
    expect(result.draft?.track).toBe('planned')
    expect(result.draft?.durationMinutes).toBe(10)
    expect(result.draft?.startMinutes).toBe(15 * 60)
    expect(result.draft?.title.toLowerCase()).toContain('outline app features')
  })

  it('parses an actual block logged just now', () => {
    const result = parseNaturalLanguage('did 20m gym warm up just now', context)
    expect(result.ok).toBe(true)
    expect(result.draft?.track).toBe('actual')
    expect(result.draft?.durationMinutes).toBe(20)
    expect(result.draft?.startMinutes).toBe(14 * 60 + 7 - 20)
    expect((result.draft?.startMinutes ?? 0) + (result.draft?.durationMinutes ?? 0)).toBe(context.nowMinutes)
    expect(result.draft?.title.toLowerCase()).toContain('gym warm up')
  })

  it('rejects empty input', () => {
    const result = parseNaturalLanguage('   ', context)
    expect(result.ok).toBe(false)
  })
})

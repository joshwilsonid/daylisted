import { describe, expect, it } from 'vitest'
import { createBlock } from './blocks'
import { toICS } from './ics'

describe('calendar file', () => {
  it('writes each activity from the day given as a local-time event, leaving out cancelled ones', () => {
    const make = (title: string, date: string, status: 'open' | 'skipped' | 'done' = 'open') =>
      createBlock({ date, track: 'planned', title, startMinutes: 22 * 60 + 30, durationMinutes: 45, status, exact: true })
    const ics = toICS([make('Call, then notes', '2026-12-23'), make('Old', '2026-12-01'), make('Off', '2026-12-23', 'skipped')], '2026-12-20')
    expect(ics).toContain('DTSTART:20261223T223000')
    expect(ics).toContain('DTEND:20261223T231500')
    expect(ics).toContain('SUMMARY:Call\\, then notes')
    expect(ics).not.toContain('Old')
    expect(ics).not.toContain('Off')
    expect(ics.split('BEGIN:VEVENT')).toHaveLength(2)
  })
})

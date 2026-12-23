import { describe, expect, it } from 'vitest'
import {
  completeTask,
  createTask,
  describeRecurrence,
  nextOccurrenceAfter,
  occursOn,
  patchTask,
  tasksForDate,
  undoLastCompletion,
  type Recurrence,
} from './tasks'

const daily: Recurrence = { every: 1, unit: 'day', weekdays: [] }

describe('recurrence', () => {
  it('repeats every N days from the start date', () => {
    const rule: Recurrence = { every: 3, unit: 'day', weekdays: [] }
    expect(occursOn(rule, '2026-12-01', '2026-12-04')).toBe(true)
    expect(occursOn(rule, '2026-12-01', '2026-12-05')).toBe(false)
    expect(occursOn(rule, '2026-12-01', '2026-11-28')).toBe(false)
  })

  it('repeats on chosen weekdays, every other week', () => {
    // 2026-12-21 is a Monday.
    const rule: Recurrence = { every: 2, unit: 'week', weekdays: [1, 4] }
    expect(nextOccurrenceAfter(rule, '2026-12-21', '2026-12-21')).toBe('2026-12-24')
    expect(nextOccurrenceAfter(rule, '2026-12-21', '2026-12-24')).toBe('2027-01-04')
  })

  it('keeps a monthly day, clamped to short months', () => {
    const rule: Recurrence = { every: 1, unit: 'month', weekdays: [] }
    expect(nextOccurrenceAfter(rule, '2027-01-31', '2027-01-31')).toBe('2027-02-28')
    expect(nextOccurrenceAfter(rule, '2027-01-31', '2027-02-28')).toBe('2027-03-31')
  })

  it('describes schedules in plain words', () => {
    expect(describeRecurrence(daily, '2026-12-21')).toBe('Daily')
    expect(describeRecurrence({ every: 1, unit: 'week', weekdays: [1, 2, 3, 4, 5] }, '2026-12-21')).toBe(
      'Weekly on weekdays',
    )
    expect(describeRecurrence({ every: 2, unit: 'month', weekdays: [] }, '2026-12-15')).toBe(
      'Every 2 months on day 15',
    )
  })

  it('defaults a weekly task to the start date weekday', () => {
    const task = createTask({ title: 'Review', recurrence: { every: 1, unit: 'week', weekdays: [] }, startDate: '2026-12-23' })
    expect(task.recurrence.weekdays).toEqual([3])
    expect(task.nextDue).toBe('2026-12-23')
  })
})

describe('completing', () => {
  it('rolls an overdue daily task to tomorrow, and undo restores it', () => {
    const task = createTask({ title: 'Stretch', recurrence: daily, startDate: '2026-12-18' })
    const done = completeTask(task, '2026-12-22')
    expect(done.nextDue).toBe('2026-12-23')
    expect(done.completions).toEqual([{ date: '2026-12-22', due: '2026-12-18' }])
    expect(undoLastCompletion(done).nextDue).toBe('2026-12-18')
  })

  it('completing early skips past the upcoming occurrence', () => {
    const weekly = createTask({ title: 'Bins', recurrence: { every: 1, unit: 'week', weekdays: [5] }, startDate: '2026-12-21' })
    expect(weekly.nextDue).toBe('2026-12-25')
    expect(completeTask(weekly, '2026-12-23').nextDue).toBe('2027-01-01')
  })

  it('recomputes the due date when the schedule changes', () => {
    const task = createTask({ title: 'Water plants', recurrence: daily, startDate: '2026-12-01' })
    const edited = patchTask(task, { recurrence: { every: 1, unit: 'week', weekdays: [6] } }, '2026-12-22')
    expect(edited.nextDue).toBe('2026-12-26')
  })
})

describe('tasksForDate', () => {
  it('shows done, current, overdue and projected occurrences', () => {
    const stretch = completeTask(createTask({ title: 'Stretch', recurrence: daily, startDate: '2026-12-22' }), '2026-12-22')
    const bins = createTask({ title: 'Bins', recurrence: { every: 1, unit: 'week', weekdays: [4] }, startDate: '2026-12-17' })

    const today = tasksForDate([stretch, bins], '2026-12-22', '2026-12-22')
    expect(today.map((item) => [item.task.title, item.done, item.actionable])).toEqual([
      ['Bins', false, true],
      ['Stretch', true, true],
    ])

    const later = tasksForDate([stretch, bins], '2026-12-24', '2026-12-22')
    expect(later.map((item) => [item.task.title, item.actionable])).toEqual([
      ['Bins', false],
      ['Stretch', false],
    ])
  })
})

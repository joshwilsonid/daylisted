import { describe, expect, it } from 'vitest'
import { byPriority, priorityOf } from './priority'
import type { Activity } from './types'

const activity = (title: string, extra: Partial<Activity> = {}): Activity => ({
  id: title,
  title,
  durationMinutes: 5,
  createdAt: '2026-12-22T00:00:00.000Z',
  ...extra,
})

describe('priority', () => {
  it('reads old ASAP and Unscheduled lists as priorities 1 and 5', () => {
    expect(priorityOf(activity('a'))).toBe(1)
    expect(priorityOf(activity('b', { list: 'asap' }))).toBe(1)
    expect(priorityOf(activity('c', { list: 'unscheduled' }))).toBe(5)
    expect(priorityOf(activity('d', { list: 'unscheduled', priority: 2 }))).toBe(2)
    expect(priorityOf(activity('e', { priority: 40 }))).toBe(10)
  })

  it('sorts by priority, keeping the order added within one priority', () => {
    const list = [activity('later', { priority: 8 }), activity('first', { priority: 1 }), activity('mid'), activity('mid2', { priority: 1 })]
    expect(byPriority(list).map((item) => item.title)).toEqual(['first', 'mid', 'mid2', 'later'])
  })
})

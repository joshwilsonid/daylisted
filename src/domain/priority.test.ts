import { describe, expect, it } from 'vitest'
import { byPriority, DEFAULT_PRIORITY, priorityOf, withHighPriorityFirst } from './priority'
import type { Activity } from './types'

const activity = (title: string, extra: Partial<Activity> = {}): Activity => ({
  id: title,
  title,
  durationMinutes: 5,
  createdAt: '2026-12-22T00:00:00.000Z',
  ...extra,
})

describe('priority', () => {
  it('reads old ASAP and Unscheduled lists as do first and the default', () => {
    expect(priorityOf(activity('a'))).toBe(10)
    expect(priorityOf(activity('b', { list: 'asap' }))).toBe(10)
    expect(priorityOf(activity('c', { list: 'unscheduled' }))).toBe(6)
    expect(priorityOf(activity('d', { list: 'unscheduled', priority: 9 }))).toBe(9)
    expect(priorityOf(activity('e', { priority: 40 }))).toBe(10)
  })

  it('sorts by priority, keeping the order added within one priority', () => {
    const list = [activity('later', { priority: 3 }), activity('first', { priority: 10 }), activity('mid'), activity('mid2', { priority: 10 })]
    expect(byPriority(list).map((item) => item.title)).toEqual(['first', 'mid', 'mid2', 'later'])
  })
})

describe('priorities saved when 1 was do first', () => {
  const saved = (priorities: (number | undefined)[]) =>
    ({ version: 1, blocks: [], reflections: {}, settings: {}, plan: priorities.map((priority, order) => ({ id: String(order), title: 'x', parentId: null, order, priority })) }) as never
  it('turn round once, keeping the same order, with the default still the default', () => {
    const turned = withHighPriorityFirst(saved([1, 2, 5, undefined, 10]))
    expect(turned.plan!.map((item) => item.priority)).toEqual([10, 9, DEFAULT_PRIORITY, undefined, 1])
    expect(withHighPriorityFirst(turned)).toBe(turned)
  })
})

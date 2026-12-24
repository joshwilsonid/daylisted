import { describe, expect, it } from 'vitest'
import { createBlock } from './blocks'
import { levelOf } from './plan'
import type { AppData, PlanItem } from './types'
import { nextUnscheduledStep, syncUniversal, unscheduledRoots } from './universal'

const now = new Date(2026, 11, 22, 10, 0)
const base = (): AppData => ({
  version: 1,
  blocks: [],
  reflections: {},
  tasks: [],
  activities: [],
  plan: [],
  settings: { zoom: 2, snapMinutes: 5 },
  sampleSeeded: true,
  sampleCleared: false,
})
const item = (id: string, parentId: string | null, order: number, extra: Partial<PlanItem> = {}): PlanItem => ({
  id,
  title: id,
  parentId,
  order,
  durationMinutes: 10,
  done: false,
  createdAt: '2026-12-22T00:00:00.000Z',
  ...extra,
})
const block = (title: string, planItemId?: string, status: 'open' | 'done' | 'skipped' = 'open') =>
  createBlock({ date: '2026-12-22', track: 'planned', title, startMinutes: 600, durationMinutes: 15, status, planItemId, exact: true }, now)

describe('universal activities', () => {
  it('gives every calendar activity a level 1 Plan item, once', () => {
    const data = { ...base(), blocks: [block('Gym'), block('Cancelled', undefined, 'skipped')] }
    const synced = syncUniversal(data)
    expect(synced.plan?.map((entry) => [entry.title, entry.origin])).toEqual([['Gym', 'calendar']])
    expect(synced.blocks[0].planItemId).toBe(synced.plan?.[0].id)
    expect(syncUniversal(synced)).toBe(synced)
  })

  it('moves the old Unscheduled list into the Plan with its priority', () => {
    const data = {
      ...base(),
      plan: [item('Build', null, 0)],
      activities: [
        { id: 'a', title: 'Renew passport', durationMinutes: 5, createdAt: '2026-12-22T00:00:00.000Z', priority: 9 },
        { id: 'b', title: 'Build', durationMinutes: 30, createdAt: '2026-12-22T00:00:00.000Z', list: 'asap' as const, planItemId: 'Build' },
      ],
    }
    const synced = syncUniversal(data)
    expect(synced.activities).toEqual([])
    expect(synced.plan?.map((entry) => [entry.title, entry.priority])).toEqual([
      ['Build', 10],
      ['Renew passport', 9],
    ])
  })

  it('drops a calendar-made item when its activity is deleted, but keeps Plan-made ones', () => {
    const plan = [item('fromCalendar', null, 0, { origin: 'calendar' }), item('fromPlan', null, 1)]
    const synced = syncUniversal({ ...base(), plan })
    expect(synced.plan?.map((entry) => entry.id)).toEqual(['fromPlan'])
  })

  it('lists unscheduled level 1 items by priority and finds the next step', () => {
    const plan = [
      item('later', null, 0, { priority: 3 }),
      item('first', null, 1, { priority: 10 }),
      item('mid', 'first', 0),
      item('a', 'mid', 0),
      item('b', 'mid', 1),
      item('onCalendar', null, 2, { priority: 10, origin: 'calendar' }),
    ]
    const blocks = [block('a', 'a'), block('onCalendar', 'onCalendar')]
    expect(unscheduledRoots(plan, blocks).map((entry) => entry.id)).toEqual(['first', 'later'])
    expect(nextUnscheduledStep(plan, blocks)?.id).toBe('b')
  })

  it('only offers steps for the calendar, not goals without them', () => {
    const plan = [item('bare goal', null, 0, { priority: 10 })]
    expect(nextUnscheduledStep(plan, [])).toBeNull()
  })

  it('turns a goal already on the calendar into a goal with a step of the same name', () => {
    const plan = [item('goal', null, 0)]
    const synced = syncUniversal({ ...base(), plan, blocks: [block('slot', 'goal')] })
    const items = synced.plan ?? []
    expect(items.map((entry) => entry.title)).toEqual(['goal', 'goal', 'goal'])
    const step = items.find((entry) => !items.some((child) => child.parentId === entry.id))
    expect(synced.blocks[0].planItemId).toBe(step?.id)
    expect(levelOf(items, step?.id ?? '')).toBe(3)
  })
  it('gives each tier the total length of its children', () => {
    const plan = [
      item('top', null, 0, { durationMinutes: 99 }),
      item('mid', 'top', 0, { durationMinutes: 1 }),
      item('a', 'mid', 0, { durationMinutes: 10 }),
      item('b', 'mid', 1, { durationMinutes: 15 }),
      item('c', 'top', 1, { durationMinutes: 5 }),
    ]
    const synced = syncUniversal({ ...base(), plan })
    const length = (id: string) => synced.plan?.find((entry) => entry.id === id)?.durationMinutes
    expect([length('top'), length('mid'), length('a'), length('c')]).toEqual([30, 25, 10, 5])
  })
})

describe('goal and milestone are not kept in notes', () => {
  it('clears notes that only repeat its goal and milestone, and keeps real notes', () => {
    const plan = [item('Work', null, 0), item('Save Money', 'Work', 0), item('Budget', 'Save Money', 0), item('Call bank', 'Save Money', 1)]
    const copied = { ...block('Budget', 'Budget'), notes: 'Work › Save Money' }
    const real = { ...block('Call bank', 'Call bank'), notes: 'Ask about the fee' }
    const synced = syncUniversal({ ...base(), plan, blocks: [copied, real] })
    expect(synced.blocks.find((entry) => entry.title === 'Budget')?.notes).toBeUndefined()
    expect(synced.blocks.find((entry) => entry.title === 'Call bank')?.notes).toBe('Ask about the fee')
    expect(syncUniversal(synced)).toBe(synced)
  })
})

describe('touching activities with the same name', () => {
  const at = (title: string, planItemId: string, start: number, minutes: number, status: 'open' | 'done' = 'open') =>
    createBlock({ date: '2026-12-22', track: 'planned', title, startMinutes: start, durationMinutes: minutes, status, planItemId, exact: true }, now)

  it('snap into one, and an emptied twin leaves the Plan', () => {
    const plan = [
      item('Work', null, 0),
      item('App', 'Work', 0),
      item('Outline', 'App', 0, { title: 'Outline' }),
      item('Outline twin', 'App', 1, { title: 'Outline' }),
    ]
    const synced = syncUniversal({ ...base(), plan, blocks: [at('Outline', 'Outline', 600, 90), at('Outline', 'Outline twin', 690, 30)] })
    expect(synced.blocks.map((block) => [block.startMinutes, block.durationMinutes, block.planItemId])).toEqual([[600, 120, 'Outline']])
    expect(synced.plan?.map((entry) => entry.id)).toEqual(['Work', 'App', 'Outline'])
  })

  it('keep done and not-done apart, and leave gaps alone', () => {
    const plan = [item('A', null, 0, { title: 'Outline' })]
    const blocks = [at('Outline', 'A', 600, 60, 'done'), at('Outline', 'A', 660, 30), at('Outline', 'A', 700, 30)]
    expect(syncUniversal({ ...base(), plan, blocks }).blocks).toHaveLength(3)
  })
})

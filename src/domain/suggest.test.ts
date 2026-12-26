import { describe, expect, it } from 'vitest'
import { createBlock } from './blocks'
import { suggestRepeats, suggestUnscheduled } from './suggest'
import type { PlanItem } from './types'

const item = (id: string, parentId: string | null, order: number, extra: Partial<PlanItem> = {}): PlanItem => ({
  id, title: id, parentId, order, durationMinutes: 10, done: false, createdAt: '', origin: 'plan', ...extra,
})
const slot = (id: string, status: 'open' | 'done' = 'open') =>
  createBlock({ date: '2026-12-24', track: 'planned', title: id, startMinutes: 600, durationMinutes: 15, status, planItemId: id, exact: true })
const plan = [
  item('Work', null, 0, { priority: 3 }), item('Bids', 'Work', 0), item('Email Bob', 'Bids', 0), item('Budget', 'Bids', 1), item('Absorb notes', 'Bids', 2),
  item('Home', null, 1, { priority: 9 }), item('Clean', 'Home', 0), item('Hoover', 'Clean', 0),
  item('Buy milk', null, 2, { priority: 1 }),
]
const titles = (text: string, blocks = [] as ReturnType<typeof slot>[], missed = [] as ReturnType<typeof slot>[], items = plan) =>
  suggestUnscheduled(items, blocks, missed, text).map((entry) => entry.title)

describe('suggestUnscheduled', () => {
  it('puts names that start with it first, then other words, then anywhere, then its goal or milestone', () => {
    expect(titles('B')).toEqual(['Budget', 'Buy milk', 'Email Bob', 'Absorb notes'])
    expect(titles('clean')).toEqual(['Hoover'])
    expect(titles('zzz')).toEqual([])
  })
  it('offers the top of the list before anything is typed', () => {
    expect(titles('Logged activity')).toEqual(['Hoover', 'Email Bob', 'Budget', 'Absorb notes', 'Buy milk'])
  })
  it('leaves out what is on the calendar or done, unless it was missed', () => {
    const blocks = [slot('Budget'), slot('Email Bob', 'done')]
    expect(titles('b', blocks)).toEqual(['Buy milk', 'Absorb notes'])
    expect(suggestUnscheduled(plan, blocks, [blocks[0]], 'bud')).toEqual([{ id: 'Budget', title: 'Budget', path: 'Work › Bids', missed: true }])
  })
  it('leaves out steps waiting for an earlier one', () => {
    expect(titles('b', [], [], plan.map((entry) => (entry.id === 'Bids' ? { ...entry, ordered: true } : entry)))).toEqual(['Buy milk', 'Email Bob'])
  })
})

describe('suggestRepeats', () => {
  const at = (id: string, startMinutes: number) => ({ ...slot(id), startMinutes })
  const names = (text: string, blocks = [] as ReturnType<typeof slot>[], items = plan) =>
    suggestRepeats(items, blocks, text, '2026-12-24', 610).map((entry) => entry.title)

  it('offers the one on now, then what is next, then unscheduled steps', () => {
    expect(names('', [at('Hoover', 700), at('Budget', 600)])).toEqual(['Budget', 'Hoover', 'Email Bob', 'Absorb notes'])
  })
  it('matches what is typed, names before goals', () => {
    expect(names('bud')).toEqual(['Budget'])
    expect(names('clean')).toEqual(['Hoover'])
  })
  it('leaves out done and already repeating ones', () => {
    const items = plan.map((entry) => (entry.id === 'Hoover' ? { ...entry, repeat: { rule: { every: 1, unit: 'day' as const, weekdays: [] }, startDate: '', filledThrough: '' } } : entry))
    expect(names('', [slot('Budget', 'done')], items)).toEqual(['Email Bob', 'Absorb notes'])
  })
})

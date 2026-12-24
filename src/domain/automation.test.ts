import { describe, expect, it } from 'vitest'
import { colourGoals, describeShifts, fileByTitle, repeatHabits, revertChange, startDay } from './automation'
import { createBlock } from './blocks'
import { fitIn } from './makeRoom'
import { addDaysISO } from './time'
import type { AppData, PlanItem, TimeBlock } from './types'

const TODAY = '2026-12-24' // a Thursday
const at = (hour: number, minute = 0) => new Date(2026, 11, 24, hour, minute)
const none = new Set<string>()
const block = (id: string, start: number, minutes: number, extra: Partial<TimeBlock> = {}): TimeBlock => ({
  ...createBlock({ date: TODAY, track: 'planned', title: id, startMinutes: start, durationMinutes: minutes, exact: true }, at(8)),
  id,
  planItemId: id,
  ...extra,
})
const item = (id: string, parentId: string | null, order = 0, extra: Partial<PlanItem> = {}): PlanItem => ({
  id, title: id, parentId, order, durationMinutes: 30, done: false, createdAt: '', origin: 'plan', ...extra,
})
const data = (blocks: TimeBlock[], plan: PlanItem[] = []): AppData => ({
  version: 1, blocks, plan, reflections: {}, settings: { zoom: 2, snapMinutes: 5 }, sampleSeeded: true, sampleCleared: true,
})

describe('goal colours', () => {
  it('go to goals without one, each different, once', () => {
    const plan = [item('A', null, 0, { color: '#3f9b5a' }), item('A1', 'A'), item('B', null, 1), item('B1', 'B'), item('C', null, 2), item('C1', 'C'), item('One-off', null, 3)]
    const result = colourGoals(data([], plan), none)!
    const colours = result.data.plan!.filter((entry) => !entry.parentId).map((entry) => entry.color)
    expect(new Set(colours.slice(0, 3)).size).toBe(3)
    expect(colours[3]).toBeUndefined()
    expect(colourGoals(data([], plan), new Set(result.keys))).toBeNull()
  })
})

describe('filing by title', () => {
  const plan = (extra: Partial<PlanItem> = {}, list: Partial<PlanItem> = {}) => [
    item('Health', null), item('Food', 'Health', 0, list), item('Lunch', 'Food', 0, extra), item('x', null, 1, { title: ' lunch', origin: 'calendar' }),
  ]
  it('makes it time on the unfinished step of that name', () => {
    const result = fileByTitle(data([block('x', 720, 30, { title: 'lunch' })], plan()), none)!
    expect(result.data.blocks[0].planItemId).toBe('Lunch')
    expect(result.data.plan!.some((entry) => entry.id === 'x')).toBe(false)
    expect(result.text).toContain('Health › Food')
  })
  it('makes a new step beside a finished one, except in an ordered list', () => {
    const blocks = [block('x', 720, 30, { title: 'lunch' })]
    expect(fileByTitle(data(blocks, plan({ done: true })), none)!.data.plan!.find((entry) => entry.id === 'x')?.parentId).toBe('Food')
    expect(fileByTitle(data(blocks, plan({ done: true }, { ordered: true })), none)).toBeNull()
  })
  it('leaves unnamed ones and ones already handled alone', () => {
    const unnamed = [item('G', null), item('M', 'G'), item('S', 'M', 0, { title: 'New activity' }), item('x', null, 1, { title: 'New activity', origin: 'calendar' })]
    expect(fileByTitle(data([block('x', 720, 30)], unnamed), none)).toBeNull()
    expect(fileByTitle(data([block('x', 720, 30)], plan()), new Set(['file:x']))).toBeNull()
  })
})

describe('habits', () => {
  const run = (offsets: number[], shift = 0) =>
    offsets.map((offset, index) => block(`w${index}`, 480 + index * shift, 20, { title: 'Stretch', date: addDaysISO(TODAY, offset), status: 'done' }))
  const plan = [0, 1, 2].map((index) => item(`w${index}`, null, index, { title: 'Stretch', origin: 'calendar' }))
  it('repeat after three days or three weeks running', () => {
    expect(repeatHabits(data(run([0, -1, -2], 10), plan), none, at(12))!.data.plan!.find((entry) => entry.id === 'w0')?.repeat?.rule).toEqual({ every: 1, unit: 'week', weekdays: [1, 2, 3, 4, 5] })
    expect(repeatHabits(data(run([0, -7, -14]), plan), none, at(12))!.data.plan!.find((entry) => entry.id === 'w0')?.repeat?.rule).toEqual({ every: 1, unit: 'week', weekdays: [4] })
  })
  it('need the days in a row and about the same time', () => {
    expect(repeatHabits(data(run([0, -1, -3]), plan), none, at(12))).toBeNull()
    expect(repeatHabits(data(run([0, -1, -2], 60), plan), none, at(12))).toBeNull()
  })
})

describe('a new day', () => {
  const plan = [item('G', null), item('M', 'G'), item('Waiting', 'M', 0), item('Late', 'M', 1), item('Old', 'M', 2), item('Call', 'M', 3)]
  it('brings over recent unfinished plans, then fills in waiting steps, from 9am', () => {
    const blocks = [
      block('Late', 900, 30, { date: '2026-12-23' }),
      block('Old', 900, 30, { date: '2026-12-10' }),
      block('Call', 960, 30, { date: '2026-12-23', fixed: true }),
    ]
    const result = startDay(data(blocks, plan), at(6))
    expect([result.carried, result.planned]).toEqual([1, 1])
    const today = result.data.blocks.filter((entry) => entry.date === TODAY).map((entry) => [entry.title, entry.startMinutes])
    expect(today).toEqual([['Late', 540], ['Waiting', 570]])
  })
  it('does nothing when there is nothing to do', () => {
    const empty = data([])
    expect(startDay(empty, at(9)).data).toBe(empty)
  })
})

describe('saying what moved, and taking it back', () => {
  it('names what made room, and undo restores only that', () => {
    const before = data([block('Read', 900, 30), block('Walk', 930, 30), block('Nap', 1100, 20)])
    const added = block('Call', 900, 30)
    const after = { ...before, blocks: fitIn([...before.blocks, added], 'Call', at(8)) }
    expect(describeShifts(before, after, after)).toBe('Moved “Read” to 3:30pm and “Walk” to 4pm.')
    expect(describeShifts(before, after, after, new Set(['Read', 'Walk']))).toBeNull()
    // Something else changed in the meantime: that stays.
    const later = { ...after, blocks: after.blocks.map((entry) => (entry.id === 'Nap' ? { ...entry, title: 'Rest' } : entry)) }
    const undone = revertChange(later, before, after)
    expect(undone.blocks.map((entry) => [entry.id, entry.startMinutes, entry.title]).sort()).toEqual([['Nap', 1100, 'Rest'], ['Read', 900, 'Read'], ['Walk', 930, 'Walk']])
  })
  it('puts back what was removed', () => {
    const before = data([block('A', 600, 30), block('B', 700, 30)])
    const after = { ...before, blocks: before.blocks.slice(0, 1) }
    expect(revertChange(after, before, after).blocks.map((entry) => entry.id)).toEqual(['A', 'B'])
  })
})

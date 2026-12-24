import { describe, expect, it } from 'vitest'
import { createBlock } from './blocks'
import { mergeTouching } from './makeRoom'
import { freeGaps, planDay, putOff, rescheduleMissed } from './scheduling'
import type { PlanItem, TimeBlock } from './types'

const DAY = '2026-12-22'
const at = (hour: number, minute = 0) => new Date(2026, 11, 22, hour, minute)
const item = (id: string, parentId: string | null, order: number, extra: Partial<PlanItem> = {}): PlanItem => ({
  id,
  title: id,
  parentId,
  order,
  durationMinutes: 30,
  done: false,
  createdAt: '2026-12-22T00:00:00.000Z',
  ...extra,
})
const block = (title: string, start: number, length: number, extra: Partial<TimeBlock> = {}): TimeBlock => ({
  ...createBlock({ date: DAY, track: 'planned', title, startMinutes: start, durationMinutes: length, exact: true }, at(8)),
  ...extra,
})
const clock = (blocks: TimeBlock[], title: string) => {
  const found = blocks.find((entry) => entry.title === title)
  return found ? `${found.date === DAY ? '' : found.date + ' '}${Math.floor(found.startMinutes / 60)}:${String(found.startMinutes % 60).padStart(2, '0')}` : 'none'
}

// Two goals, each goal › milestone › steps. Errands is the higher priority.
const plan = [
  item('Work', null, 0, { priority: 6 }),
  item('Ship', 'Work', 0),
  item('Write', 'Ship', 0, { durationMinutes: 60 }),
  item('Test', 'Ship', 1, { durationMinutes: 30 }),
  item('Errands', null, 1, { priority: 10 }),
  item('Post', 'Errands', 0),
  item('Letter', 'Post', 0, { durationMinutes: 15 }),
]

describe('free time', () => {
  it('lists the gaps between activities', () => {
    const blocks = [block('A', 600, 30), block('B', 660, 30), block('Gone', 700, 30, { status: 'skipped' })]
    expect(freeGaps(blocks, DAY, 570, 780)).toEqual([
      { start: 570, end: 600 },
      { start: 630, end: 660 },
      { start: 690, end: 780 },
    ])
  })
})

describe('plan my day', () => {
  it('fills free time from now, top priority first, keeping each goal’s steps in order', () => {
    const lunch = block('Lunch', 12 * 60 + 30, 60)
    const { blocks, placed, left } = planDay([lunch], plan, DAY, at(11, 2))
    expect(placed.map((entry) => entry.title)).toEqual(['Letter', 'Write', 'Test'])
    expect([clock(blocks, 'Letter'), clock(blocks, 'Write'), clock(blocks, 'Test')]).toEqual(['11:05', '11:20', '13:30'])
    expect(clock(blocks, 'Lunch')).toBe('12:30')
    expect(left).toBe(0)
  })

  it('leaves what doesn’t fit before the end of the day', () => {
    const { placed, left } = planDay([], plan, DAY, at(21, 20))
    expect(placed.map((entry) => entry.title)).toEqual(['Letter'])
    expect(left).toBe(2)
  })
})

describe('missed activities', () => {
  it('move to the next free time today, highest priority first', () => {
    const work = block('Write', 9 * 60, 60, { planItemId: 'Write' })
    const post = block('Letter', 10 * 60, 15, { planItemId: 'Letter' })
    const meeting = block('Meeting', 11 * 60, 60)
    const { blocks, moved } = rescheduleMissed([work, post, meeting], plan, at(10, 40))
    expect(moved.map((entry) => entry.title)).toEqual(['Letter', 'Write'])
    expect([clock(blocks, 'Letter'), clock(blocks, 'Write'), clock(blocks, 'Meeting')]).toEqual(['10:40', '12:00', '11:00'])
  })

  it('leave anything still inside the 15-minute overrun window alone', () => {
    const { moved } = rescheduleMissed([block('Just ended', 10 * 60, 30)], plan, at(10, 40))
    expect(moved).toEqual([])
  })
})

describe('not now', () => {
  it('moves the plans after it up and puts it after the next one', () => {
    const blocks = [block('Now', 10 * 60, 60), block('Next', 11 * 60, 30), block('After', 11 * 60 + 30, 15), block('Later', 14 * 60, 30)]
    const result = putOff(blocks, blocks[0].id, at(10, 10))
    expect(result).not.toBeNull()
    const next = result?.blocks ?? []
    expect([clock(next, 'Next'), clock(next, 'After'), clock(next, 'Now'), clock(next, 'Later')]).toEqual(['10:10', '10:40', '10:55', '14:00'])
  })

  it('goes to tomorrow morning when today is full', () => {
    const blocks = [block('Now', 22 * 60, 60), block('Call', 23 * 60, 60, { track: 'actual', status: 'done' })]
    const result = putOff(blocks, blocks[0].id, at(22, 0))
    expect(clock(result?.blocks ?? [], 'Now')).toBe('2026-12-23 9:00')
  })
})

describe('pieces of one activity', () => {
  it('join up when they touch', () => {
    const blocks = [block('Write', 600, 30, { planItemId: 'Write' }), block('Write', 630, 20, { planItemId: 'Write' }), block('Write', 700, 10, { planItemId: 'Write' })]
    const merged = mergeTouching(blocks)
    expect(merged.map((entry) => [entry.startMinutes, entry.durationMinutes])).toEqual([
      [600, 50],
      [700, 10],
    ])
  })
})

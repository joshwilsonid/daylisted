import { describe, expect, it } from 'vitest'
import { createBlock } from './blocks'
import { historyByItem, minutesSpent } from './history'
import { mergeTouching } from './makeRoom'
import type { PlanItem, TimeBlock } from './types'

const item = (id: string, title: string, parentId: string | null, origin: PlanItem['origin'] = 'plan'): PlanItem => ({
  id, title, parentId, order: 0, durationMinutes: 30, done: false, createdAt: '', origin,
})
const on = (id: string, date: string, planItemId: string, minutes: number, extra: Partial<TimeBlock> = {}): TimeBlock => ({
  ...createBlock({ date, track: 'planned', title: 'x', startMinutes: 540, durationMinutes: minutes, status: 'done', planItemId, exact: true }),
  id,
  ...extra,
})

describe('historyByItem', () => {
  const plan = [
    item('g', 'Health', null), item('m', 'Move', 'g'), item('walk', 'Walk', 'm'), item('run', 'Run', 'm'),
    item('one', 'walk ', null, 'calendar'), item('other', 'Run', null),
  ]
  const blocks = [
    on('a', '2026-12-20', 'walk', 30),
    on('b', '2026-12-22', 'one', 20),
    on('c', '2026-12-21', 'run', 45),
    on('d', '2026-12-23', 'walk', 60, { status: 'open' }),
    on('e', '2026-12-23', 'walk', 60, { status: 'skipped' }),
    on('copy', '2026-12-20', 'walk', 30, { track: 'actual', plannedBlockId: 'a' }),
  ]
  const ids = (id: string) => historyByItem(blocks, plan).get(id)?.map((block) => block.id)

  it('has what was done, latest first, one-offs of the same name included', () => {
    expect(ids('walk')).toEqual(['b', 'a'])
    expect(ids('one')).toEqual(['b', 'a'])
    // Two planned steps that share a name are different things.
    expect(ids('other')).toEqual([])
  })
  it('adds up everything under a goal, each once', () => {
    expect(ids('g')).toEqual(['b', 'c', 'a'])
    expect(minutesSpent(historyByItem(blocks, plan).get('g')!)).toBe(95)
  })
})

it('keeps what was logged when two touching ones join up', () => {
  const [joined] = mergeTouching([on('a', '2026-12-20', 'walk', 30, { notes: '2 km' }), on('b', '2026-12-20', 'walk', 30, { startMinutes: 570, notes: '3 km' })])
  expect([joined.durationMinutes, joined.notes]).toEqual([60, '2 km\n3 km'])
})

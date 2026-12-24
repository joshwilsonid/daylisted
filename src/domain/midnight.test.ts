import { describe, expect, it } from 'vitest'
import { createBlock } from './blocks'
import { fitIn, resolveOverlaps } from './makeRoom'
import { extendOverruns } from './reschedule'
import { moveItemSlots } from './scheduling'
import type { PlanItem, TimeBlock } from './types'

const TODAY = '2026-12-24'
const at = (hour: number, minute = 0) => new Date(2026, 11, 24, hour, minute)
const block = (id: string, start: number, minutes: number): TimeBlock => ({
  ...createBlock({ date: TODAY, track: 'planned', title: id, startMinutes: start, durationMinutes: minutes, exact: true }, at(8)),
  id,
  planItemId: id,
})
const overlaps = (blocks: TimeBlock[]) =>
  blocks.some((a) => blocks.some((b) => a.id < b.id && a.date === b.date && a.startMinutes < b.startMinutes + b.durationMinutes && b.startMinutes < a.startMinutes + a.durationMinutes))
const place = (blocks: TimeBlock[]) => Object.fromEntries(blocks.map((entry) => [entry.id, [entry.date.slice(8), entry.startMinutes]]))

describe('near midnight', () => {
  const evening = [block('Kindle', 1390, 5), block('Find', 1395, 5), block('Read', 1400, 25), block('Reflect', 1425, 10)]
  it('what no longer fits goes to the next morning, never on top of each other', () => {
    const next = fitIn([...evening, block('Bed', 1390, 30)], 'Bed', at(20))
    expect(overlaps(next)).toBe(false)
    expect(place(next)).toEqual({ Bed: ['24', 1390], Kindle: ['24', 1420], Find: ['24', 1425], Read: ['25', 540], Reflect: ['24', 1430] })
  })
  it('running over does the same', () => {
    const { blocks } = extendOverruns([block('Film', 1380, 50), block('Bed', 1430, 10)], at(23, 50))
    expect(overlaps(blocks)).toBe(false)
    expect(place(blocks).Bed).toEqual(['25', 540])
  })
  it('a pile saved before is spread out', () => {
    const pile = ['A', 'B', 'C'].map((id) => block(id, 1435, 5))
    expect(overlaps(resolveOverlaps(pile, at(20)))).toBe(false)
  })
  it('a goal moved late keeps its steps in a row', () => {
    const item = (id: string, parentId: string | null, order = 0): PlanItem => ({ id, title: id, parentId, order, durationMinutes: 20, done: false, createdAt: '', origin: 'plan' })
    const plan = [item('G', null), item('M', 'G'), item('S1', 'M', 0), item('S2', 'M', 1), item('S3', 'M', 2)]
    const moved = moveItemSlots([block('S1', 900, 20), block('S2', 920, 20), block('S3', 940, 20)], plan, 'G', TODAY, 1420, at(8))!
    expect(place(moved)).toEqual({ S1: ['24', 1380], S2: ['24', 1400], S3: ['24', 1420] })
  })
})

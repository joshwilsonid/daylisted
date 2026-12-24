import { describe, expect, it } from 'vitest'
import { applyAssistantActions } from './assistantActions'
import { createBlock } from './blocks'
import { dropIn, looksFixed, settleSchedule } from './fixed'
import { fitIn } from './makeRoom'
import { waitingOn } from './plan'
import { extendOverruns } from './reschedule'
import { putOff, rescheduleMissed } from './scheduling'
import type { AppData, PlanItem, TimeBlock } from './types'

const DAY = '2026-12-24'
const at = (hour: number, minute = 0) => new Date(2026, 11, 24, hour, minute)
const block = (title: string, start: number, minutes: number, extra: Partial<TimeBlock> = {}): TimeBlock => ({
  ...createBlock({ date: DAY, track: 'planned', title, startMinutes: start, durationMinutes: minutes, exact: true }, at(8)),
  id: title,
  ...extra,
})
const item = (id: string, parentId: string | null, order: number, extra: Partial<PlanItem> = {}): PlanItem => ({
  id, title: id, parentId, order, durationMinutes: 30, done: false, createdAt: '', ...extra,
})
const data = (blocks: TimeBlock[], plan: PlanItem[] = []): AppData => ({
  version: 1, blocks, plan, reflections: {}, settings: { zoom: 2, snapMinutes: 5 }, sampleSeeded: true, sampleCleared: true,
})
const times = (blocks: TimeBlock[]) =>
  [...blocks].sort((a, b) => a.date.localeCompare(b.date) || a.startMinutes - b.startMinutes).map((entry) => [entry.title, entry.startMinutes, entry.durationMinutes])

describe('fixed activities', () => {
  it('stay put when something lands on them, which goes after and pushes later plans', () => {
    const blocks = [block('Call', 900, 60, { fixed: true }), block('Read', 960, 30), block('Walk', 915, 30)]
    const settled = settleSchedule(data(fitIn(blocks, 'Walk', at(8))), at(8))
    expect(times(settled.blocks)).toEqual([['Call', 900, 60], ['Walk', 960, 30], ['Read', 990, 30]])
  })

  it('split a longer provisional plan around them, losing no time', () => {
    const settled = settleSchedule(data([block('Write', 840, 120), block('Call', 900, 30, { fixed: true })]), at(8))
    expect(times(settled.blocks)).toEqual([['Write', 840, 60], ['Call', 900, 30], ['Write', 930, 60]])
  })

  it('go around several in a row, and on to the next morning when the day is full', () => {
    const two = settleSchedule(data([block('A', 900, 30, { fixed: true }), block('B', 930, 30, { fixed: true }), block('Walk', 900, 20)]), at(8))
    expect(times(two.blocks).at(-1)).toEqual(['Walk', 960, 20])
    const late = settleSchedule(data([block('Party', 1200, 230, { fixed: true }), block('Walk', 1210, 30)]), at(8))
    expect(late.blocks.find((entry) => entry.id === 'Walk')).toMatchObject({ date: '2026-12-25', startMinutes: 540 })
  })

  it('are never moved when missed or put off, and stop an overrun', () => {
    const call = block('Call', 600, 30, { fixed: true })
    expect(rescheduleMissed([call], [], at(12)).moved).toEqual([])
    expect(putOff([call], 'Call', at(9))).toBeNull()
    const run = extendOverruns([block('Write', 540, 60), call], at(10, 2))
    expect(run.extended).toEqual([])
    expect(times(run.blocks)).toEqual([['Write', 540, 60], ['Call', 600, 30]])
  })

  it('are recognised by title, unless you said otherwise', () => {
    expect(['Dentist', 'Team meeting', 'Flight to Rome'].every(looksFixed)).toBe(true)
    expect(['Book dentist', 'Meeting notes', 'Prepare for interview', 'Lunch'].some(looksFixed)).toBe(false)
    const settled = settleSchedule(data([block('Dentist', 900, 30), block('Team meeting', 1000, 30, { fixed: false })]), at(8))
    expect(settled.blocks.map((entry) => entry.fixed)).toEqual([true, false])
  })

  it('leave everything alone when nothing needs moving', () => {
    const same = data([block('Lunch', 720, 30), block('Call', 900, 30, { fixed: true })])
    expect(settleSchedule(same, at(8))).toBe(same)
  })
})

describe('ordered lists', () => {
  const plan = (ordered: boolean) => [item('Goal', null, 0), item('List', 'Goal', 0, { ordered }), item('One', 'List', 0), item('Two', 'List', 1), item('Three', 'List', 2)]
  const step = (title: string, start: number, extra: Partial<TimeBlock> = {}) => block(title, start, 30, { planItemId: title, ...extra })

  it('make each step wait until the one before is done or cancelled', () => {
    const blocks = [step('One', 600), step('Two', 630)]
    expect(waitingOn(plan(true), blocks, 'Two')?.id).toBe('One')
    expect(waitingOn(plan(true), blocks, 'One')).toBeNull()
    expect(waitingOn(plan(false), blocks, 'Two')).toBeNull()
    expect(waitingOn(plan(true), [step('One', 600, { status: 'done' })], 'Two')).toBeNull()
    expect(waitingOn(plan(true), [step('One', 600, { status: 'skipped' })], 'Two')).toBeNull()
  })

  it('move later steps back when an earlier one moves', () => {
    const settled = settleSchedule(data([step('One', 700), step('Two', 630), step('Three', 660)], plan(true)), at(8))
    expect(times(settled.blocks)).toEqual([['One', 700, 30], ['Two', 730, 30], ['Three', 760, 30]])
    const loose = data([step('One', 700), step('Two', 630)], plan(false))
    expect(settleSchedule(loose, at(8))).toBe(loose)
  })

  it('move a step back whole when the one before is dropped on it', () => {
    const blocks = [step('One', 645), step('Two', 630), step('Three', 660), block('Walk', 700, 30)]
    const settled = settleSchedule(data(fitIn(blocks, 'One', at(8)), plan(true)), at(8))
    expect(times(settled.blocks)).toEqual([['One', 645, 30], ['Two', 675, 30], ['Three', 705, 30], ['Walk', 735, 30]])
  })

  it('send a step dropped too early straight to its place, cutting nothing up', () => {
    const blocks = [step('One', 600), step('Two', 630), step('Three', 610)]
    const settled = settleSchedule(data(dropIn(blocks, plan(true), 'Three', at(8)), plan(true)), at(8))
    expect(times(settled.blocks)).toEqual([['One', 600, 30], ['Two', 630, 30], ['Three', 660, 30]])
  })

  it('go around a fixed activity on the way back, still in order', () => {
    const blocks = [step('One', 700), step('Two', 630), step('Three', 660), block('Call', 740, 30, { fixed: true })]
    const settled = settleSchedule(data(blocks, plan(true)), at(8))
    expect(times(settled.blocks)).toEqual([['One', 700, 30], ['Two', 730, 10], ['Call', 740, 30], ['Two', 770, 20], ['Three', 790, 30]])
    const again = settleSchedule(settled, at(8))
    expect(again).toBe(settled)
  })

  it('also work between milestones, and leave a fixed step in place', () => {
    const goals = [item('Goal', null, 0, { ordered: true }), item('M1', 'Goal', 0), item('M2', 'Goal', 1), item('One', 'M1', 0), item('Two', 'M2', 0)]
    expect(waitingOn(goals, [], 'Two')?.id).toBe('One')
    const settled = settleSchedule(data([step('One', 700), step('Two', 630, { fixed: true })], goals), at(8))
    expect(settled.blocks.find((entry) => entry.id === 'Two')?.startMinutes).toBe(630)
  })

  it('stop the assistant ticking a waiting step', () => {
    const blocks = [step('One', 600), step('Two', 630)]
    const result = applyAssistantActions(blocks, [{ kind: 'update', id: 'Two', patch: { status: 'done' } }], at(8), plan(true))
    expect(result.waiting).toEqual([{ title: 'Two', first: 'One' }])
    expect(result.blocks.find((entry) => entry.id === 'Two')?.status).toBe('open')
  })
})

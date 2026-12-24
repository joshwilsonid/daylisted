import { describe, expect, it } from 'vitest'
import { createBlock } from './blocks'
import { logKey, logPast } from './logPast'
import type { AppData, PlanItem, TimeBlock } from './types'

const NOW = new Date(2026, 11, 24, 14, 0)
const block = (id: string, start: number, extra: Partial<TimeBlock> = {}): TimeBlock => ({
  ...createBlock({ date: '2026-12-24', track: 'planned', title: id, startMinutes: start, durationMinutes: 30, exact: true }, NOW),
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
const change = (before: AppData, id: string, patch: Partial<TimeBlock>): AppData => ({
  ...before,
  blocks: before.blocks.map((entry) => (entry.id === id ? { ...entry, ...patch } : entry)),
})
const statuses = (result: { data: AppData }) => result.data.blocks.map((entry) => entry.status)

describe('editing something in the past logs it', () => {
  it('when moved there, or renamed, resized or given notes there', () => {
    const later = data([block('A', 900)])
    expect(statuses(logPast(later, change(later, 'A', { startMinutes: 600 }), { mine: ['A'] }, undefined, NOW))).toEqual(['done'])
    expect(statuses(logPast(later, change(later, 'A', { date: '2026-12-23' }), { mine: ['A'] }, undefined, NOW))).toEqual(['done'])
    const missed = data([block('A', 600)])
    for (const patch of [{ title: 'B' }, { durationMinutes: 45 }, { notes: 'Went well' }]) {
      expect(statuses(logPast(missed, change(missed, 'A', patch), { mine: ['A'] }, undefined, NOW))).toEqual(['done'])
    }
    expect(statuses(logPast(missed, missed, { edited: ['A'] }, undefined, NOW))).toEqual(['done'])
  })
  it('but not when nothing changed, it is still on, it was cancelled, or only the app moved it', () => {
    const missed = data([block('A', 600)])
    expect(logPast(missed, missed, { mine: ['A'] }, undefined, NOW).data).toBe(missed)
    const on = data([block('A', 900)])
    expect(statuses(logPast(on, change(on, 'A', { startMinutes: 825 }), { mine: ['A'] }, undefined, NOW))).toEqual(['open'])
    const cancelled = data([block('A', 600, { status: 'skipped' })])
    expect(statuses(logPast(cancelled, change(cancelled, 'A', { title: 'B' }), { mine: ['A'] }, undefined, NOW))).toEqual(['skipped'])
    expect(statuses(logPast(missed, change(missed, 'A', { durationMinutes: 20 }), { mine: ['X'] }, undefined, NOW))).toEqual(['open'])
  })
  it('and unticking, or undoing the logging, is respected', () => {
    const done = data([block('A', 600, { status: 'done' })])
    expect(statuses(logPast(done, change(done, 'A', { status: 'open' }), { mine: ['A'] }, undefined, NOW))).toEqual(['open'])
    const missed = data([block('A', 600)])
    expect(statuses(logPast(missed, change(missed, 'A', { title: 'B' }), { mine: ['A'] }, new Set([logKey('A')]), NOW))).toEqual(['open'])
  })
  it('plans it again when it moves on to a time still to come, unless it was ticked by hand', () => {
    const logged = data([block('A', 600, { status: 'done', loggedByEdit: true })])
    expect(statuses(logPast(logged, change(logged, 'A', { startMinutes: 1000 }), { mine: ['A'] }, undefined, NOW))).toEqual(['open'])
    const ticked = data([block('A', 600, { status: 'done' })])
    expect(statuses(logPast(ticked, change(ticked, 'A', { startMinutes: 1000 }), { mine: ['A'] }, undefined, NOW))).toEqual(['done'])
  })
  it('logs steps put there from the Plan, leaving what they split alone', () => {
    const before = data([block('Missed', 540)])
    const asked = { ...before, blocks: [...before.blocks, block('new', 600, { planItemId: 'S' }), block('rest', 630, { planItemId: 'Missed' })] }
    expect(statuses(logPast(before, asked, { placed: ['S'] }, undefined, NOW))).toEqual(['open', 'done', 'open'])
  })
  it('holds a step whose list is done in order, unless the earlier one is logged with it', () => {
    const plan = [item('G', null), item('M', 'G', 0, { ordered: true }), item('A', 'M', 0), item('B', 'M', 1)]
    const before = data([block('A', 900), block('B', 930)], plan)
    const onlyB = logPast(before, change(before, 'B', { startMinutes: 600 }), { mine: ['B'] }, undefined, NOW)
    expect([statuses(onlyB), onlyB.held?.first.id]).toEqual([['open', 'open'], 'A'])
    const both = change(change(before, 'A', { startMinutes: 570 }), 'B', { startMinutes: 600 })
    expect(statuses(logPast(before, both, { mine: ['A', 'B'] }, undefined, NOW))).toEqual(['done', 'done'])
  })
})

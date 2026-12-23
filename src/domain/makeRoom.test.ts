import { describe, expect, it } from 'vitest'
import { createBlock } from './blocks'
import { fitIn, makeRoom, resolveOverlaps } from './makeRoom'
import type { BlockStatus, Track } from './types'

// 22 Dec 2026, 14:20 local time.
const now = new Date(2026, 11, 22, 14, 20)
const at = (h: number, m = 0) => h * 60 + m
const make = (title: string, start: number, minutes: number, status: BlockStatus = 'open', track: Track = 'planned', date = '2026-12-22') =>
  createBlock({ date, track, title, startMinutes: start, durationMinutes: minutes, status, exact: true }, now)
const view = (blocks: { title: string; startMinutes: number; durationMinutes: number; status: string }[]) =>
  blocks
    .slice()
    .sort((a, b) => a.startMinutes - b.startMinutes)
    .map((b) => `${b.title} ${Math.floor(b.startMinutes / 60)}:${String(b.startMinutes % 60).padStart(2, '0')} ${b.durationMinutes}m ${b.status}`)

describe('makeRoom', () => {
  it('in the past, cuts the break out of the activity it lands in', () => {
    const build = make('Build', at(11), 60, 'done')
    const bins = make('Check bins', at(11, 20), 10, 'done', 'actual')
    const { blocks, split } = makeRoom([build], bins, now)
    expect(split).toEqual(['Build'])
    expect(view([...blocks, bins])).toEqual(['Build 11:00 20m done', 'Check bins 11:20 10m done', 'Build 11:30 30m done'])
  })

  it('mid-task, keeps the time so far as done and resumes the rest after the break', () => {
    const build = make('Build', at(14), 60)
    const bins = make('Check bins', at(14, 20), 10)
    const { blocks } = makeRoom([build], bins, now)
    expect(view([...blocks, bins])).toEqual(['Build 14:00 20m done', 'Check bins 14:20 10m open', 'Build 14:30 40m open'])
  })

  it('in the future, pushes later plans along until a gap absorbs the extra time', () => {
    const build = make('Build', at(16), 60)
    const call = make('Call', at(17), 30)
    const walk = make('Walk', at(17, 30), 30)
    const dinner = make('Dinner', at(19), 60)
    const bins = make('Check bins', at(16, 30), 15)
    const { blocks, previous } = makeRoom([build, call, walk, dinner], bins, now)
    expect(view([...blocks, bins])).toEqual([
      'Build 16:00 30m open',
      'Check bins 16:30 15m open',
      'Build 16:45 30m open',
      'Call 17:15 30m open',
      'Walk 17:45 30m open',
      'Dinner 19:00 60m open',
    ])
    expect(previous.map((block) => block.title).sort()).toEqual(['Build', 'Call', 'Walk'])
  })

  it('leaves other days, cancelled activities and free time alone', () => {
    const other = make('Tomorrow', at(16), 60, 'open', 'planned', '2026-12-23')
    const cancelled = make('Cancelled', at(16), 60, 'skipped')
    const later = make('Later', at(18), 30)
    const bins = make('Check bins', at(16, 30), 10)
    const { blocks, previous, added } = makeRoom([other, cancelled, later], bins, now)
    expect(blocks).toEqual([other, cancelled, later])
    expect(previous).toEqual([])
    expect(added).toEqual([])
  })
})

describe('one activity at a time after a move', () => {
  it('splits the activity a moved one is dropped onto, and the rest carries on after it', () => {
    const polish = make('Polish', at(16, 30), 90)
    const lunch = { ...make('Lunch', at(17), 30), updatedAt: '2026-12-22T15:00:00.000Z' }
    expect(view(fitIn([polish, lunch], lunch.id, now))).toEqual(['Polish 16:30 30m open', 'Lunch 17:00 30m open', 'Polish 17:30 60m open'])
  })

  it('repairs a saved overlap: the most recently changed one keeps its place', () => {
    const polish = { ...make('Polish', at(16, 30), 90), updatedAt: '2026-12-22T10:00:00.000Z' }
    const lunch = { ...make('Lunch', at(17), 30), updatedAt: '2026-12-22T11:00:00.000Z' }
    expect(view(resolveOverlaps([polish, lunch], now))).toEqual(['Polish 16:30 30m open', 'Lunch 17:00 30m open', 'Polish 17:30 60m open'])
  })

  it('leaves blocks alone when nothing overlaps', () => {
    const blocks = [make('A', at(16), 30), make('B', at(16, 30), 30)]
    expect(resolveOverlaps(blocks, now)).toBe(blocks)
  })
})


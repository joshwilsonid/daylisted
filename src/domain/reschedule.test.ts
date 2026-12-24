import { describe, expect, it } from 'vitest'
import { createBlock, touchBlock } from './blocks'
import { activityOn, drawnToNow, extendOverruns, finishAtNow, restoreFinished, settleMove } from './reschedule'
import type { BlockStatus } from './types'

// 22 Dec 2026, 13:20 local time.
const now = new Date(2026, 11, 22, 13, 20)
const plan = (start: number, minutes: number, status: BlockStatus = 'open', date = '2026-12-22') =>
  createBlock({ date, track: 'planned', title: 'Implementation', startMinutes: start, durationMinutes: minutes, status, exact: true }, now)

describe('settleMove', () => {
  it('keeps the time already spent as done and moves the rest when a running event is pushed later', () => {
    const before = plan(13 * 60, 60)
    const after = touchBlock(before, { startMinutes: 16 * 60 }, now)
    const { moved, done } = settleMove(before, after, now)
    expect(done).toMatchObject({ startMinutes: 13 * 60, durationMinutes: 20, status: 'done', title: 'Implementation' })
    expect(moved).toMatchObject({ id: before.id, startMinutes: 16 * 60, durationMinutes: 40, status: 'open' })
  })

  it('does the same for an event set to in progress by hand', () => {
    const before = plan(13 * 60, 60, 'in_progress')
    const { moved, done } = settleMove(before, touchBlock(before, { date: '2026-12-23', startMinutes: 9 * 60 }, now), now)
    expect(done?.durationMinutes).toBe(20)
    expect(moved).toMatchObject({ date: '2026-12-23', status: 'open', durationMinutes: 40 })
  })

  it('just moves it, back to planned, when under 5 minutes were spent', () => {
    const before = plan(13 * 60 + 17, 60, 'in_progress')
    const { moved, done } = settleMove(before, touchBlock(before, { startMinutes: 15 * 60 }, now), now)
    expect(done).toBeNull()
    expect(moved).toMatchObject({ status: 'open', durationMinutes: 60 })
  })

  it('leaves moves into the past, small nudges that still cover now, and finished events alone', () => {
    const running = plan(13 * 60, 60)
    expect(settleMove(running, touchBlock(running, { startMinutes: 13 * 60 + 10 }, now), now).done).toBeNull()
    expect(settleMove(running, touchBlock(running, { startMinutes: 9 * 60 }, now), now).done).toBeNull()
    const finished = plan(13 * 60, 60, 'done')
    const moved = touchBlock(finished, { startMinutes: 16 * 60 }, now)
    expect(settleMove(finished, moved, now)).toEqual({ moved, done: null })
  })
})

describe('finishAtNow', () => {
  it('cuts a running event off at now and marks it done', () => {
    expect(finishAtNow(plan(13 * 60, 60), now)).toMatchObject({ startMinutes: 13 * 60, durationMinutes: 20, status: 'done' })
  })

  it('keeps at least the minimum length, and ignores events that are not running', () => {
    expect(finishAtNow(plan(13 * 60 + 17, 60), now)?.durationMinutes).toBe(5)
    expect(finishAtNow(plan(15 * 60, 60), now)).toBeNull()
    expect(finishAtNow(plan(13 * 60, 60, 'open', '2026-12-21'), now)).toBeNull()
  })
})

describe('restoreFinished', () => {
  it('unticking puts back the planned length, the later piece, and removes what was started', () => {
    const first = { ...plan(13 * 60, 60), planItemId: 'item' }
    const later = { ...plan(15 * 60, 30), planItemId: 'item' }
    const finished = finishAtNow(first, now)!
    const started = plan(13 * 60 + 20, 30)
    const ticked = [
      { ...finished, finishedEarly: { ...finished.finishedEarly!, removed: [later], started: started.id } },
      started,
    ]
    const back = restoreFinished(ticked, first.id, now)
    expect(back.map((b) => `${b.startMinutes} ${b.durationMinutes} ${b.status}`).sort()).toEqual(['780 60 open', '900 30 open'])
    expect(back.find((b) => b.id === first.id)?.finishedEarly).toBeUndefined()
  })
})

describe('extendOverruns', () => {
  it('gives an unticked activity that just ended another 5 minutes, and moves the next one along', () => {
    const work = plan(12 * 60 + 30, 50) // 12:30-13:20, now 13:20
    const lunch = { ...plan(13 * 60 + 20, 30), title: 'Lunch' }
    const { blocks, extended } = extendOverruns([work, lunch], now)
    expect(extended.map((b) => b.durationMinutes)).toEqual([55])
    const byTitle = Object.fromEntries(blocks.map((b) => [b.title, `${b.startMinutes}+${b.durationMinutes}`]))
    expect(byTitle).toEqual({ Implementation: `${12 * 60 + 30}+55`, Lunch: `${13 * 60 + 25}+30` })
  })

  it('leaves done, long-past and future activities alone', () => {
    const blocks = [plan(12 * 60, 60, 'done'), plan(10 * 60, 30), plan(14 * 60, 30)]
    expect(extendOverruns(blocks, now).extended).toEqual([])
  })

  it('carries on to now after a sleep, with later plans still in order after it', () => {
    const work = { ...plan(10 * 60, 30), title: 'Work' } // ended at 10:30; it's 13:20
    const later = [
      { ...plan(10 * 60 + 30, 30), title: 'A' },
      { ...plan(11 * 60, 30), title: 'B' },
      { ...plan(13 * 60 + 5, 10), title: 'C' },
    ]
    const { blocks, extended } = extendOverruns([work, ...later], now, undefined, work.id)
    expect(extended.map((b) => b.title)).toEqual(['Work'])
    const end = 13 * 60 + 25
    expect(blocks.map((b) => [b.title, b.startMinutes, b.durationMinutes])).toEqual(
      expect.arrayContaining([['Work', 600, 205], ['A', end, 30], ['B', end + 30, 30], ['C', end + 60, 10]]),
    )
    expect(finishAtNow(extended[0], now)?.durationMinutes).toBe(200)
  })

  it('stops at something done since', () => {
    const work = plan(10 * 60, 30)
    const lunch = plan(12 * 60, 30, 'done')
    expect(extendOverruns([work, lunch], now, undefined, work.id).extended[0].durationMinutes).toBe(120)
  })

  it('is drawn exactly to now, unless time was added by hand', () => {
    const over = { ...plan(12 * 60, 85), overrunMinutes: 25 }
    expect(drawnToNow(over, '2026-12-22', 13 * 60 + 22).durationMinutes).toBe(82)
    const added = { ...plan(12 * 60, 115), overrunMinutes: 25 }
    expect(drawnToNow(added, '2026-12-22', 13 * 60 + 32)).toBe(added)
    expect(activityOn([over, plan(14 * 60, 30)], now)).toBe(over)
  })
})

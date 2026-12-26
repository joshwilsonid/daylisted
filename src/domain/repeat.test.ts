import { describe, expect, it } from 'vitest'
import { createBlock } from './blocks'
import { missedBlocks, upcomingBlocks } from './insights'
import { planStatus } from './plan'
import { changeRepeatDays, changeRepeats, fillRepeats, isSameSession, REPEAT_DAYS_AHEAD, repeatFrom, repeatProgress, setRepeat, spreadTimes, startRepeat } from './repeat'
import { liveSlots } from './scheduling'
import type { PlanItem, TimeBlock } from './types'

const TODAY = '2026-12-23' // a Wednesday
const step: PlanItem = { id: 's', title: 'Stretch', parentId: null, order: 0, durationMinutes: 20, done: false, createdAt: '2026-12-01T00:00:00.000Z' }
const first: TimeBlock = {
  ...createBlock({ date: TODAY, track: 'planned', title: 'Stretch', startMinutes: 8 * 60, durationMinutes: 20, planItemId: 's', exact: true }),
}
const days = (blocks: TimeBlock[]) => blocks.filter((block) => block.planItemId === 's').map((block) => block.date).sort()

function repeating(rule: Parameters<typeof setRepeat>[3], blocks: TimeBlock[] = [first]) {
  const set = setRepeat(blocks, [step], 's', rule, TODAY)
  return fillRepeats(set.blocks, set.plan, TODAY)
}

describe('repeating activities', () => {
  it('fills a daily repeat two weeks ahead at the same time and length', () => {
    const { blocks } = repeating({ every: 1, unit: 'day', weekdays: [] })
    expect(days(blocks)).toHaveLength(REPEAT_DAYS_AHEAD + 1)
    expect(blocks.every((block) => block.startMinutes === 8 * 60 && block.durationMinutes === 20)).toBe(true)
    expect(blocks.filter((block) => block.repeated)).toHaveLength(REPEAT_DAYS_AHEAD)
  })

  it('repeats weekly on the chosen days only', () => {
    // Monday and Wednesday.
    const { blocks } = repeating({ every: 1, unit: 'week', weekdays: [1, 3] })
    expect(days(blocks)).toEqual(['2026-12-23', '2026-12-28', '2026-12-30', '2027-01-04'])
  })

  it('moves a repeat later that day rather than overlap something', () => {
    const busy = createBlock({ date: '2026-12-24', track: 'planned', title: 'Call', startMinutes: 8 * 60, durationMinutes: 30, exact: true })
    const { blocks } = repeating({ every: 1, unit: 'day', weekdays: [] }, [first, busy])
    expect(blocks.find((block) => block.planItemId === 's' && block.date === '2026-12-24')?.startMinutes).toBe(8 * 60 + 30)
  })

  it('keeps a deleted repeat deleted', () => {
    const { blocks, plan } = repeating({ every: 1, unit: 'day', weekdays: [] })
    const without = blocks.filter((block) => block.date !== '2026-12-25')
    expect(days(fillRepeats(without, plan, TODAY).blocks)).not.toContain('2026-12-25')
  })

  it('changing or stopping the rule clears untouched future repeats', () => {
    const { blocks, plan } = repeating({ every: 1, unit: 'day', weekdays: [] })
    const stopped = setRepeat(blocks, plan, 's', null, TODAY)
    expect(days(fillRepeats(stopped.blocks, stopped.plan, TODAY).blocks)).toEqual([TODAY])
  })

  it('stops repeating once nothing of it is left on the calendar', () => {
    const { plan } = repeating({ every: 1, unit: 'day', weekdays: [] })
    expect(fillRepeats([], plan, TODAY).plan[0].repeat).toBeUndefined()
  })

  it('is never finished: ticking today leaves it done today, and open the next day', () => {
    const { blocks, plan } = repeating({ every: 1, unit: 'day', weekdays: [] })
    const ticked = blocks.map((block) => (block.date === TODAY ? { ...block, status: 'done' as const } : block))
    expect(planStatus(plan, ticked, 's', TODAY)).toBe('done')
    expect(planStatus(plan, ticked, 's', '2026-12-24')).toBe('open')
  })

  it('moving it moves only the next repeat, and lists show only the next one', () => {
    const { blocks, plan } = repeating({ every: 1, unit: 'day', weekdays: [] })
    expect(liveSlots(blocks, plan, 's')).toHaveLength(1)
    const ids = new Set(['s'])
    expect(upcomingBlocks(blocks, TODAY, 7 * 60, 14, ids)).toHaveLength(1)
    const yesterday = { ...first, id: 'old', date: '2026-12-22' }
    expect(missedBlocks([yesterday, ...blocks], TODAY, 12 * 60, 14, ids).map((block) => block.date)).toEqual([TODAY])
  })
})

describe('handling repeats from Plan', () => {
  const now = new Date(2026, 11, 23, 14, 0) // Wednesday, 2pm
  const weekdays = { every: 1, unit: 'week' as const, weekdays: [1, 2, 3, 4, 5] }

  it('starts something with no time in the first free time the rule covers', () => {
    const busy = createBlock({ date: TODAY, track: 'planned', title: 'Call', startMinutes: 14 * 60, durationMinutes: 30, exact: true })
    const today = startRepeat([busy], [step], 's', weekdays, now)!
    expect([today.first.date, today.first.startMinutes, today.first.durationMinutes]).toEqual([TODAY, 14 * 60 + 30, 20])
    const monday = startRepeat([], [step], 's', { every: 1, unit: 'week', weekdays: [1] }, now)!
    expect([monday.first.date, monday.first.startMinutes]).toEqual(['2026-12-28', 9 * 60])
    expect(days(fillRepeats(monday.blocks, monday.plan, TODAY).blocks)).toEqual(['2026-12-28', '2027-01-04'])
  })

  it('changes the time and length of the next one and all after it, not ones gone by', () => {
    const { blocks, plan } = repeating({ every: 1, unit: 'day', weekdays: [] })
    const changed = changeRepeats(blocks, plan, 's', { startMinutes: 10 * 60, durationMinutes: 45 }, now)
    const filled = fillRepeats(changed.blocks, changed.plan, TODAY).blocks
    expect(days(filled)).toEqual(days(blocks))
    expect(filled.find((block) => block.date === TODAY)?.startMinutes).toBe(8 * 60)
    expect(filled.filter((block) => block.date > TODAY).every((block) => block.startMinutes === 10 * 60 && block.durationMinutes === 45)).toBe(true)
  })

  it('moves the next one when its day is no longer covered', () => {
    const { blocks, plan } = repeating({ every: 1, unit: 'day', weekdays: [] })
    const changed = changeRepeatDays(blocks, plan, 's', { every: 1, unit: 'week', weekdays: [1] }, '2026-12-24', now)
    expect(days(fillRepeats(changed.blocks, changed.plan, TODAY).blocks)).toEqual([TODAY, '2026-12-28', '2027-01-04'])
  })
})

describe('repeatFrom', () => {
  const daily = { every: 1, unit: 'day' as const, weekdays: [] }
  const clock = (hour: number, minute = 0) => new Date(2026, 11, 23, hour, minute)
  const own = (blocks: TimeBlock[]) => blocks.filter((block) => block.planItemId === 's').map((block) => [block.date, block.startMinutes])

  it('keeps the slot it has when nothing was changed, even while it is on', () => {
    const made = repeatFrom([first], [step], 's', daily, TODAY, 480, clock(8, 5))!
    expect(made.blocks).toEqual([first])
    expect(made.plan[0].repeat?.startDate).toBe(TODAY)
  })
  it('moves its slot to a chosen day and time', () => {
    expect(own(repeatFrom([first], [step], 's', daily, '2026-12-25', 600, clock(7))!.blocks)).toEqual([['2026-12-25', 600]])
  })
  it('leaves one under way alone and starts the repeats at the new time', () => {
    expect(own(repeatFrom([first], [step], 's', daily, TODAY, 420, clock(8, 5))!.blocks)).toEqual([[TODAY, 480], ['2026-12-24', 420]])
  })
  it('gives it a time when it has none', () => {
    expect(own(repeatFrom([], [step], 's', daily, '2026-12-26', undefined, clock(8))!.blocks)).toEqual([['2026-12-26', 540]])
    expect(own(repeatFrom([], [step], 's', daily, TODAY, 420, clock(8))!.blocks)).toEqual([['2026-12-24', 420]])
  })
})

describe('several times a day', () => {
  const rule = { every: 1, unit: 'week' as const, weekdays: [1, 3, 5], perDay: 3 }
  const early = new Date(2026, 11, 23, 7, 0)
  const set = (from = first, now = early, to: Parameters<typeof setRepeat>[3] = rule) => {
    const made = setRepeat([from], [step], 's', to, TODAY, now)
    return fillRepeats(made.blocks, made.plan, TODAY, now)
  }
  const on = (blocks: TimeBlock[], date: string) => blocks.filter((block) => block.date === date).map((block) => block.startMinutes / 60).sort((a, b) => a - b)

  it('spreads them over the day, around the time it has', () => {
    expect(spreadTimes(480, 3)).toEqual([480, 840, 1200])
    expect(spreadTimes(19 * 60, 2)).toEqual([540, 1140])
    expect(spreadTimes(930, 3)).toEqual([540, 930, 1200])
  })
  it('fills each on the chosen days, today included', () => {
    const { blocks } = set()
    expect(on(blocks, TODAY)).toEqual([8, 14, 20])
    expect(on(blocks, '2026-12-24')).toEqual([])
    expect(on(blocks, '2026-12-25')).toEqual([8, 14, 20])
    // Settling again adds nothing.
    const again = fillRepeats(blocks, set().plan, TODAY, early)
    expect(again.changed).toBe(false)
  })
  it('leaves out today’s times that have gone by', () => {
    expect(on(set({ ...first, startMinutes: 900 }, new Date(2026, 11, 23, 14, 0)).blocks, TODAY)).toEqual([15, 20])
  })
  it('changes one of the times, and goes back to once a day', () => {
    const { blocks, plan } = set()
    const moved = setRepeat(blocks, plan, 's', { ...rule, times: [600, 840, 1200] }, TODAY, early)
    const after = fillRepeats(moved.blocks, moved.plan, TODAY, early)
    expect(on(after.blocks, TODAY)).toEqual([10, 14, 20])
    expect(on(after.blocks, '2026-12-25')).toEqual([10, 14, 20])
    const once = setRepeat(after.blocks, after.plan, 's', { ...rule, perDay: 1 }, TODAY, early)
    const single = fillRepeats(once.blocks, once.plan, TODAY, early)
    expect(on(single.blocks, TODAY)).toEqual([10])
    expect(on(single.blocks, '2026-12-25')).toEqual([10])
  })
  it('counts each day and week by itself', () => {
    const { blocks, plan } = set()
    const ticked = blocks.map((block) => (block.date === TODAY && block.startMinutes === 480 ? { ...block, status: 'done' as const } : block))
    expect(repeatProgress(ticked, plan[0], TODAY)).toEqual({ day: { done: 1, of: 3 }, week: { done: 1, of: 6 } })
    expect(planStatus(plan, ticked, 's', TODAY)).toBe('in_progress')
  })
  it('doesn’t count times that had gone by when it was set up', () => {
    const { blocks, plan } = set({ ...first, startMinutes: 900 }, new Date(2026, 11, 23, 14, 0))
    expect(repeatProgress(blocks, plan[0], TODAY)).toEqual({ day: { done: 0, of: 2 }, week: { done: 0, of: 5 } })
  })
  it('ticking one never settles another day’s or time’s', () => {
    const { blocks, plan } = set()
    for (const done of blocks) expect(blocks.filter((other) => other.id !== done.id && isSameSession(plan, done, other))).toEqual([])
    // A piece it was split into does belong to it.
    expect(isSameSession(plan, blocks[0], { ...blocks[0], id: 'piece', repeated: undefined })).toBe(true)
  })
  it('changes the length of all that follow', () => {
    const { blocks, plan } = set()
    const longer = changeRepeats(blocks, plan, 's', { durationMinutes: 45 }, early)
    const after = fillRepeats(longer.blocks, longer.plan, TODAY, early).blocks
    expect(after).toHaveLength(blocks.length)
    expect(after.every((block) => block.durationMinutes === 45)).toBe(true)
  })
})

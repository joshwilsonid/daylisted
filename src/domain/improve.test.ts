import { describe, expect, it } from 'vitest'
import { buildImprovePrompt, parseImproveReply } from '../ai/improve'
import { createBlock } from './blocks'
import { activitiesToImprove, localImprovement } from './improve'
import { mergeTouching } from './makeRoom'
import { setRepeat } from './repeat'
import type { PlanItem, TimeBlock } from './types'

const item = (id: string, title: string, origin: PlanItem['origin'] = 'plan'): PlanItem => ({
  id, title, parentId: null, order: 0, durationMinutes: 30, done: false, createdAt: '', origin,
})
const on = (date: string, title: string, improve?: string, extra: Partial<TimeBlock> = {}): TimeBlock => ({
  ...createBlock({ date, track: 'planned', title, startMinutes: 540, durationMinutes: 30, status: 'done', exact: true }),
  improve,
  ...extra,
})

describe('activitiesToImprove', () => {
  it('groups the answers of each activity, latest first, leaving out those with none', () => {
    const plan = [item('w', 'Walk'), item('c1', 'Coffee', 'calendar'), item('c2', 'coffee ', 'calendar')]
    const found = activitiesToImprove(
      [
        on('2026-12-20', 'Walk', 'Go earlier', { planItemId: 'w', overrunMinutes: 10 }),
        on('2026-12-22', 'Walk', ' Leave my phone ', { planItemId: 'w', overrunMinutes: 20, moves: 1 }),
        on('2026-12-21', 'Walk', '  ', { planItemId: 'w' }),
        on('2026-12-23', 'Coffee', 'Sit outside', { planItemId: 'c1' }),
        on('2026-12-19', 'coffee ', 'Less sugar', { planItemId: 'c2' }),
        on('2026-12-23', 'Email'),
      ],
      plan,
    )
    expect(found.map((entry) => [entry.title, entry.answers.map((answer) => answer.text)])).toEqual([
      ['Coffee', ['Sit outside', 'Less sugar']],
      ['Walk', ['Leave my phone', 'Go earlier']],
    ])
    expect(found[1].facts).toEqual(['Done 3 times, 1h 30m in all', 'ran over twice, by 15 min on average', 'moved once'])
  })
  it('knows when an answer has changed', () => {
    const sign = (text: string) => activitiesToImprove([on('2026-12-20', 'Walk', text)], [])[0].signature
    expect(sign('a')).toBe(sign('a'))
    expect(sign('a')).not.toBe(sign('b'))
  })
})

describe('localImprovement', () => {
  it('names what comes up most, and what the calendar shows', () => {
    const [walk] = activitiesToImprove(
      [
        on('2026-12-20', 'Walk', 'Go earlier', { overrunMinutes: 12 }),
        on('2026-12-21', 'Walk', 'Start earlier, and leave my phone', { overrunMinutes: 12 }),
      ],
      [],
    )
    expect(localImprovement(walk)).toEqual({
      summary: 'You wrote about starting earlier in 2 of 2 answers.',
      tips: ['Schedule it earlier in the day.', 'Remove distractions before you start.', 'Plan about 15 more minutes: it ran over twice.'],
    })
  })
  it('quotes the answer when there is nothing to go on', () => {
    const [walk] = activitiesToImprove([on('2026-12-20', 'Walk', 'Try the river path')], [])
    expect(localImprovement(walk)).toEqual({ summary: 'Your idea: “Try the river path”', tips: [] })
  })
})

describe('the AI summary', () => {
  const activities = activitiesToImprove([on('2026-12-21', 'Walk', 'Go earlier'), on('2026-12-20', 'Email', 'Batch it')], [])
  it('sends the answers and reads the reply by activity', () => {
    expect(buildImprovePrompt(activities)).toContain('"id":"a2","activity":"Email"')
    const reply = parseImproveReply('{"activities":[{"id":"a1","summary":"Go sooner.","tips":["Leave at 8",3]},{"id":"a9","summary":"x","tips":[]}]}', activities)
    expect([...reply]).toEqual([['title:walk', { summary: 'Go sooner.', tips: ['Leave at 8'] }]])
    expect(() => parseImproveReply('{"activities":[]}', activities)).toThrow()
  })
  it('keeps a long history within the size allowed', () => {
    const many = Array.from({ length: 12 }, (_, a) => Array.from({ length: 20 }, (_, day) => on(`2026-11-${String(day + 1).padStart(2, '0')}`, `Activity ${a}`, 'x'.repeat(2000), { notes: 'y'.repeat(2000) }))).flat()
    expect(buildImprovePrompt(activitiesToImprove(many, [])).length).toBeLessThan(40_000)
  })
})

describe('answers are kept', () => {
  it('when the repeat rule changes', () => {
    const blocks = [on('2026-12-23', 'Walk', undefined, { planItemId: 'w', status: 'open' }), on('2026-12-24', 'Walk', 'Go earlier', { planItemId: 'w', status: 'open', repeated: true })]
    expect(setRepeat(blocks, [item('w', 'Walk')], 'w', null, '2026-12-23').blocks).toHaveLength(2)
  })
  it('when two touching ones join up', () => {
    const joined = mergeTouching([on('2026-12-23', 'Walk', 'One', { planItemId: 'w' }), on('2026-12-23', 'Walk', 'Two', { planItemId: 'w', startMinutes: 570 })])
    expect(joined.map((block) => block.improve)).toEqual(['One\nTwo'])
  })
})

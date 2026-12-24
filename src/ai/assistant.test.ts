import { describe, expect, it } from 'vitest'
import { createBlock } from '../domain/blocks'
import { buildAssistantPrompt, parseAssistantReply } from './assistant'

const walk = createBlock({ date: '2026-12-22', track: 'planned', title: 'Walk', startMinutes: 930, durationMinutes: 30, exact: true })
const old = createBlock({ date: '2026-11-01', track: 'planned', title: 'Old', startMinutes: 600, durationMinutes: 30, exact: true })
const request = {
  today: '2026-12-22',
  viewing: '2026-12-22',
  nowMinutes: 16 * 60,
  blocks: [walk, old],
  history: [{ role: 'user' as const, text: 'hi' }],
  message: 'Move the walk to 5pm',
}

describe('buildAssistantPrompt', () => {
  it('lists nearby events with short ids and leaves out distant ones', () => {
    const { prompt, refs } = buildAssistantPrompt(request)
    expect(prompt).toContain('e1 | 15:30-16:00 (30 min) | planned | Walk | planned')
    expect(prompt).not.toContain('Old')
    expect(prompt).toContain('Today: Tuesday 2026-12-22')
    expect(prompt).toContain('User: hi')
    expect(refs.get('e1')).toBe(walk.id)
  })
})

describe('parseAssistantReply', () => {
  const { refs } = buildAssistantPrompt(request)
  const empty = { id: null, track: null, date: null, title: null, startTime: null, durationMinutes: null, status: null, notes: null }

  it('turns model fields into checked changes', () => {
    const result = parseAssistantReply(
      JSON.stringify({
        reply: 'Moved your walk to 5:00 PM and cancelled nothing.',
        actions: [
          { ...empty, type: 'update', id: 'e1', startTime: '17:00', status: 'cancelled' },
          { ...empty, type: 'add', track: 'planned', date: '2026-12-23', title: 'Yoga', startTime: '10:00', durationMinutes: 60, status: 'planned' },
        ],
      }),
      refs,
      '2026-12-22',
    )
    expect(result.actions).toEqual([
      { kind: 'update', id: walk.id, patch: { startMinutes: 1020, status: 'skipped' } },
      { kind: 'add', block: { track: 'planned', date: '2026-12-23', title: 'Yoga', startMinutes: 600, durationMinutes: 60, status: 'open' } },
    ])
    expect(result.rejected).toBe(0)
  })

  it('rejects unknown ids, bad times and bad dates', () => {
    const result = parseAssistantReply(
      JSON.stringify({
        reply: 'ok',
        actions: [
          { ...empty, type: 'delete', id: 'e99' },
          { ...empty, type: 'add', title: 'Late', startTime: '25:00' },
          { ...empty, type: 'update', id: 'e1', date: '2026-02-30' },
        ],
      }),
      refs,
      '2026-12-22',
    )
    expect(result.actions).toEqual([])
    expect(result.rejected).toBe(3)
  })
})

describe('the Plan in the assistant', () => {
  const item = (id: string, parentId: string | null, order: number, extra = {}) => ({
    id,
    title: id,
    parentId,
    order,
    durationMinutes: 20,
    done: false,
    createdAt: '2026-12-22T00:00:00.000Z',
    ...extra,
  })
  const plan = [item('Work', null, 0, { priority: 9 }), item('Ship', 'Work', 0), item('Write tests', 'Ship', 0)]
  const withPlan = { ...request, plan, message: 'Put write tests on at 5' }

  it('lists goals, milestones and steps with p ids and their state', () => {
    const { prompt, refs } = buildAssistantPrompt(withPlan)
    expect(prompt).toContain('p1 | goal | Work | priority 9 | has waiting steps')
    expect(prompt).toContain('p3 | step | Write tests | 20 min | waiting')
    expect(refs.get('p3')).toBe('Write tests')
  })

  it('turns Plan replies into Plan actions, and refuses ids of the wrong kind', () => {
    const { refs } = buildAssistantPrompt(withPlan)
    const empty = { id: null, track: null, date: null, title: null, startTime: null, durationMinutes: null, status: null, notes: null, parent: null, priority: null }
    const result = parseAssistantReply(
      JSON.stringify({
        reply: 'Done',
        actions: [
          { ...empty, type: 'schedule', id: 'p3', startTime: '17:00' },
          { ...empty, type: 'plan_add', title: 'Release notes', parent: 'p2', durationMinutes: 15 },
          { ...empty, type: 'plan_day', date: '2026-12-23' },
          { ...empty, type: 'schedule', id: 'e1' },
          { ...empty, type: 'update', id: 'p1', title: 'x' },
        ],
      }),
      refs,
      '2026-12-22',
    )
    expect(result.actions).toEqual([
      { kind: 'schedule', planId: 'Write tests', date: '2026-12-22', startMinutes: 17 * 60 },
      { kind: 'plan_add', title: 'Release notes', parentId: 'Ship', durationMinutes: 15, priority: undefined },
      { kind: 'plan_day', date: '2026-12-23' },
    ])
    expect(result.rejected).toBe(2)
  })
})

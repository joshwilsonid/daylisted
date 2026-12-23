import { describe, expect, it } from 'vitest'
import { applyAssistantActions, revertAssistantChanges } from './assistantActions'
import { createBlock } from './blocks'

const walk = createBlock({ date: '2026-12-22', track: 'planned', title: 'Walk', startMinutes: 930, durationMinutes: 30, exact: true })
const notes = createBlock({ date: '2026-12-22', track: 'planned', title: 'Notes', startMinutes: 990, durationMinutes: 30, exact: true })

describe('applyAssistantActions', () => {
  it('adds, moves, shortens, cancels and deletes in one turn', () => {
    const { blocks, dates } = applyAssistantActions(
      [walk, notes],
      [
        { kind: 'add', block: { track: 'planned', date: '2026-12-23', title: 'Yoga', startMinutes: 600, durationMinutes: 60, status: 'open' } },
        { kind: 'update', id: walk.id, patch: { startMinutes: 1020, durationMinutes: 20 } },
        { kind: 'update', id: notes.id, patch: { status: 'skipped' } },
      ],
    )
    expect(blocks.find((block) => block.title === 'Yoga')?.date).toBe('2026-12-23')
    expect(blocks.find((block) => block.id === walk.id)).toMatchObject({ startMinutes: 1020, durationMinutes: 20 })
    expect(blocks.find((block) => block.id === notes.id)?.status).toBe('skipped')
    expect(dates.sort()).toEqual(['2026-12-22', '2026-12-23'])

    const deleted = applyAssistantActions(blocks, [{ kind: 'delete', id: walk.id }])
    expect(deleted.blocks.some((block) => block.id === walk.id)).toBe(false)
  })

  it('marks a planned event done without adding a copy', () => {
    const { blocks } = applyAssistantActions([walk], [{ kind: 'update', id: walk.id, patch: { status: 'done' } }])
    expect(blocks).toHaveLength(1)
    expect(blocks[0]).toMatchObject({ id: walk.id, status: 'done' })
  })

  it('undo reverses only its own turn', () => {
    const turn = applyAssistantActions(
      [walk, notes],
      [
        { kind: 'add', block: { track: 'planned', date: '2026-12-22', title: 'Gym', startMinutes: 420, durationMinutes: 60, status: 'open' } },
        { kind: 'update', id: walk.id, patch: { startMinutes: 1020 } },
        { kind: 'delete', id: notes.id },
      ],
    )
    // A later manual edit that Undo must keep.
    const later = turn.blocks.map((block) => (block.title === 'Gym' ? block : block)).concat(
      createBlock({ date: '2026-12-22', track: 'actual', title: 'Coffee', startMinutes: 480, durationMinutes: 10, exact: true }),
    )
    const reverted = revertAssistantChanges(later, turn.undo)
    expect(reverted.map((block) => block.title).sort()).toEqual(['Coffee', 'Notes', 'Walk'])
    expect(reverted.find((block) => block.id === walk.id)?.startMinutes).toBe(930)
  })
})

describe('assistant Plan actions', () => {
  const item = (id: string, parentId: string | null, order: number) => ({
    id,
    title: id,
    parentId,
    order,
    durationMinutes: 20,
    done: false,
    createdAt: '2026-12-22T00:00:00.000Z',
  })
  const plan = [item('Work', null, 0), item('Ship', 'Work', 0), item('Write', 'Ship', 0), item('Test', 'Ship', 1)]
  const now = new Date(2026, 11, 22, 8, 0)

  it('schedules a goal’s steps in order, and one Undo takes them off and restores the Plan', () => {
    const turn = applyAssistantActions(
      [],
      [
        { kind: 'schedule', planId: 'Work', date: '2026-12-22', startMinutes: 600 },
        { kind: 'plan_add', title: 'Docs', parentId: 'Ship' },
      ],
      now,
      plan,
    )
    expect(turn.blocks.map((block) => [block.title, block.startMinutes])).toEqual([
      ['Write', 600],
      ['Test', 620],
    ])
    expect(turn.plan.map((entry) => entry.title)).toContain('Docs')
    expect(revertAssistantChanges(turn.blocks, turn.undo)).toEqual([])
    expect(turn.undo.plan).toBe(plan)
  })
})

describe('scheduling something already on the calendar', () => {
  it('moves its slots there instead of doing nothing', () => {
    const plan = [
      { id: 'G', title: 'G', parentId: null, order: 0, durationMinutes: 20, done: false, createdAt: '' },
      { id: 'M', title: 'M', parentId: 'G', order: 0, durationMinutes: 20, done: false, createdAt: '' },
      { id: 'S', title: 'S', parentId: 'M', order: 0, durationMinutes: 20, done: false, createdAt: '' },
    ]
    const now = new Date(2026, 11, 22, 8, 0)
    const first = applyAssistantActions([], [{ kind: 'schedule', planId: 'S', date: '2026-12-22', startMinutes: 19 * 60 }], now, plan)
    const second = applyAssistantActions(first.blocks, [{ kind: 'schedule', planId: 'S', date: '2026-12-23', startMinutes: 600 }], now, plan)
    expect(second.blocks.map((block) => [block.date, block.startMinutes])).toEqual([['2026-12-23', 600]])
    expect(revertAssistantChanges(second.blocks, second.undo).map((block) => [block.date, block.startMinutes])).toEqual([['2026-12-22', 19 * 60]])
  })
})

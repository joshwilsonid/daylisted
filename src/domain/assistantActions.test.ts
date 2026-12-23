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

import { describe, expect, it } from 'vitest'
import { createBlock } from './blocks'
import { canMove, childrenOf, leavesOf, levelOf, moveItem, planStatus, totalMinutes } from './plan'
import type { PlanItem } from './types'

const item = (id: string, parentId: string | null, order: number, durationMinutes = 5, done = false): PlanItem => ({
  id,
  title: id,
  parentId,
  order,
  durationMinutes,
  done,
  createdAt: '2026-12-22T00:00:00.000Z',
})

// Build app (1) > Design (2) > Sketch, Review (3); Build app > Code (2); Chores (1)
const tree = [
  item('build', null, 0),
  item('design', 'build', 0),
  item('sketch', 'design', 0, 15),
  item('review', 'design', 1, 10),
  item('code', 'build', 1, 30),
  item('chores', null, 1, 5),
]

describe('plan tiers', () => {
  it('works out levels, the steps to do and total lengths', () => {
    expect(levelOf(tree, 'sketch')).toBe(3)
    expect(levelOf(tree, 'code')).toBe(2)
    expect(leavesOf(tree, 'build').map((entry) => entry.id)).toEqual(['sketch', 'review', 'code'])
    expect(totalMinutes(tree, 'build')).toBe(55)
    expect(totalMinutes(tree, 'chores')).toBe(5)
  })

  it('never lets an item go past level 3 or under itself', () => {
    expect(canMove(tree, 'chores', 'design')).toBe(true)
    expect(canMove(tree, 'design', 'code')).toBe(false)
    expect(canMove(tree, 'build', 'sketch')).toBe(false)
    expect(canMove(tree, 'build', 'chores')).toBe(false)
    expect(canMove(tree, 'code', 'chores')).toBe(true)
  })

  it('moves an item under a new parent at a position and renumbers both lists', () => {
    const moved = moveItem(tree, 'code', 'design', 1)
    expect(childrenOf(moved, 'design').map((entry) => entry.id)).toEqual(['sketch', 'code', 'review'])
    expect(childrenOf(moved, 'build').map((entry) => [entry.id, entry.order])).toEqual([['design', 0]])
    expect(moveItem(tree, 'design', 'code', 0)).toBe(tree)
  })

  it('reorders siblings', () => {
    const moved = moveItem(tree, 'chores', null, 0)
    expect(childrenOf(moved, null).map((entry) => entry.id)).toEqual(['chores', 'build'])
  })

  it('rolls status up from subtasks and from the calendar', () => {
    const now = new Date(2026, 11, 22, 10, 0)
    const sketchDone = createBlock({ date: '2026-12-22', track: 'planned', title: 'Sketch', startMinutes: 540, durationMinutes: 15, status: 'done', planItemId: 'sketch', exact: true }, now)
    expect(planStatus(tree, [sketchDone], 'sketch')).toBe('done')
    expect(planStatus(tree, [sketchDone], 'design')).toBe('in_progress')
    expect(planStatus(tree, [sketchDone], 'build')).toBe('in_progress')
    const ticked = tree.map((entry) => (entry.id === 'review' ? { ...entry, done: true } : entry))
    expect(planStatus(ticked, [sketchDone], 'design')).toBe('done')
    expect(planStatus(tree, [], 'chores')).toBe('open')
  })
})

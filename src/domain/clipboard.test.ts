import { describe, expect, it } from 'vitest'
import { childrenOf } from './plan'
import { clipFromText, clipText, copyPlan, pastePlan } from './clipboard'
import type { PlanItem } from './types'

const item = (id: string, parentId: string | null, order: number): PlanItem => ({
  id,
  title: id,
  parentId,
  order,
  durationMinutes: 10,
  done: id === 'b1',
  createdAt: '',
})
const plan = [item('a', null, 0), item('a1', 'a', 0), item('a2', 'a', 1), item('b', null, 1), item('b1', 'b', 0)]

describe('clipboard', () => {
  it('copies a subtree once even when a child is picked too', () => {
    const clip = copyPlan(plan, ['a1', 'a'])
    expect(clip?.kind === 'plan' && clip.roots).toEqual(['a'])
    expect(clip?.kind === 'plan' && clip.items.map((entry) => entry.id).sort()).toEqual(['a', 'a1', 'a2'])
  })

  it('pastes fresh copies right after the target, not done', () => {
    const clip = copyPlan(plan, ['b'])
    if (clip?.kind !== 'plan') throw new Error()
    const { items, added } = pastePlan(plan, clip, 'a')
    const roots = childrenOf(items, null).map((entry) => entry.id)
    expect(roots).toEqual(['a', added[0], 'b'])
    const copyChild = items.find((entry) => entry.parentId === added[0])
    expect(copyChild?.title).toBe('b1')
    expect(copyChild?.done).toBe(false)
  })

  it('pastes a step after a step, at its level', () => {
    const clip = copyPlan(plan, ['a1'])
    if (clip?.kind !== 'plan') throw new Error()
    const { items, added } = pastePlan(plan, clip, 'a1')
    expect(childrenOf(items, 'a').map((entry) => entry.id)).toEqual(['a1', added[0], 'a2'])
  })

  it('turns an indented list into goals and steps, and back', () => {
    const clip = clipFromText('- Move house\n  - Pack\n    - Books\n  - Book van\nCall mum')
    if (!clip) throw new Error()
    expect(clip.roots.length).toBe(2)
    expect(clipText(clip)).toBe('Move house\n  Pack\n    Books\n  Book van\nCall mum')
  })
})

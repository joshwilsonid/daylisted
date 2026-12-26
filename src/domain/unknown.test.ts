import { describe, expect, it } from 'vitest'
import { parseAssistantReply } from '../ai/assistant'
import { applyAssistantActions, revertAssistantChanges, type AssistantAction } from './assistantActions'
import { colourGoals, fileByTitle, revertChange } from './automation'
import { levelOf, newPlanItem } from './plan'
import { pathOf } from './scheduling'
import type { AppData, PlanItem } from './types'
import { syncUniversal } from './universal'

const now = new Date(2026, 11, 26, 8, 0)
const add = (title: string, startMinutes: number): AssistantAction => ({
  kind: 'add',
  block: { track: 'planned', date: '2026-12-26', title, startMinutes, durationMinutes: 30, status: 'open' },
})
const data = (blocks: AppData['blocks'], plan: PlanItem[]) => ({ version: 1, blocks, plan, reflections: {}, settings: {} }) as unknown as AppData
const run = (from: AppData, ...actions: AssistantAction[]) => {
  const turn = applyAssistantActions(from.blocks, actions, now, from.plan)
  return { turn, data: syncUniversal({ ...from, blocks: turn.blocks, plan: turn.plan }) }
}

describe('tasks from the AI prompt', () => {
  it('are steps under one Unknown goal and milestone', () => {
    const { data: after } = run(data([], []), add('Gym', 600), add('Call Bob', 700))
    const plan = after.plan!
    expect(plan.map((item) => item.title)).toEqual(['Unknown', 'Unknown', 'Gym', 'Call Bob'])
    for (const block of after.blocks) {
      expect(levelOf(plan, block.planItemId!)).toBe(3)
      expect(pathOf(plan, block.planItemId!)).toEqual(['Unknown', 'Unknown'])
    }
  })
  it('take Unknown with them when the last one is deleted', () => {
    const { data: after } = run(data([], []), add('Gym', 600))
    expect(run(after, { kind: 'delete', id: after.blocks[0].id }).data.plan).toEqual([])
  })
  it('undo one without losing a later one', () => {
    const first = run(data([], []), add('Gym', 600))
    const second = run(first.data, add('Call Bob', 700)).data
    const { undo } = first.turn
    const plan = revertChange(second, { ...second, plan: undo.plan }, { ...second, plan: undo.planAfter }).plan
    const after = syncUniversal({ ...second, blocks: revertAssistantChanges(second.blocks, undo), plan })
    expect(after.plan!.map((item) => item.title).sort()).toEqual(['Call Bob', 'Unknown', 'Unknown'])
    expect(pathOf(after.plan!, after.blocks[0].planItemId!)).toEqual(['Unknown', 'Unknown'])
  })
  it('go to the step already called that, and Unknown gets no colour', () => {
    const goal = newPlanItem([], 'Health', null)
    const milestone = newPlanItem([goal], 'Fit', goal.id)
    const step = newPlanItem([goal, milestone], 'Gym', milestone.id)
    const { data: after } = run(data([], [goal, milestone, step]), add('Gym', 600))
    expect(colourGoals({ ...after, plan: after.plan!.filter((item) => item.id !== goal.id) }, new Set())).toBeNull()
    const filed = syncUniversal(fileByTitle(after, new Set())!.data)
    expect(filed.blocks[0].planItemId).toBe(step.id)
    expect(filed.plan!.map((item) => item.title)).toEqual(['Health', 'Fit', 'Gym'])
  })
  it('added to the Plan without a time wait there as steps', () => {
    const { actions } = parseAssistantReply('{"reply":"ok","actions":[{"type":"plan_add","title":"Buy paint","parent":"unknown"}]}', new Map(), '2026-12-26')
    const { data: after } = run(data([], []), ...actions)
    expect(levelOf(after.plan!, after.plan!.find((item) => item.title === 'Buy paint')!.id)).toBe(3)
  })
})

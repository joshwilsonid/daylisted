import { childrenOf, newPlanItem } from './plan'
import { DEFAULT_PRIORITY } from './priority'
import type { PlanItem } from './types'

/** The goal, and the milestone in it, for steps whose real ones aren't known yet. */
export const UNKNOWN = 'Unknown'

const isNamedUnknown = (item: PlanItem) => item.title.trim().toLowerCase() === UNKNOWN.toLowerCase()

export function isUnknownGoal(item: PlanItem): boolean {
  return item.parentId === null && isNamedUnknown(item)
}

/** The Unknown milestone, if there is one. */
export function unknownMilestone(plan: PlanItem[]): PlanItem | undefined {
  return childrenOf(plan, null)
    .filter(isUnknownGoal)
    .flatMap((goal) => childrenOf(plan, goal.id))
    .find(isNamedUnknown)
}

/**
 * Something asked for in the AI prompt is a step (level 3). Its goal and milestone aren't known, so it
 * goes under Unknown › Unknown, made when first needed. Those two are marked calendar-made, so they go
 * again once nothing is left in them.
 */
export function addUnknownStep(plan: PlanItem[], step: PlanItem): PlanItem[] {
  let next = plan
  const make = (parentId: string | null): PlanItem => {
    const made: PlanItem = { ...newPlanItem(next, UNKNOWN, parentId), origin: 'calendar', emoji: '❓', ...(parentId === null ? { priority: DEFAULT_PRIORITY } : {}) }
    next = [...next, made]
    return made
  }
  const milestone = unknownMilestone(plan) ?? make((childrenOf(plan, null).find(isUnknownGoal) ?? make(null)).id)
  return [...next, { ...step, parentId: milestone.id, order: childrenOf(next, milestone.id).length }]
}

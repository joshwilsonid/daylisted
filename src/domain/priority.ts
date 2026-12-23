import type { Activity } from './types'

/** 1 is do first (what used to be ASAP), 10 is whenever. */
export const PRIORITIES = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const
export const TOP_PRIORITY = 1
export const DEFAULT_PRIORITY = 5

/** An activity's priority; older saves had an ASAP list (priority 1) and an Unscheduled one (5). */
export function priorityOf(activity: Activity): number {
  if (typeof activity.priority === 'number') return clampPriority(activity.priority)
  return activity.list === 'unscheduled' ? DEFAULT_PRIORITY : TOP_PRIORITY
}

export function clampPriority(value: number): number {
  return Math.min(10, Math.max(1, Math.round(value)))
}

/** Highest priority first; equal priorities keep the order they were added. */
export function byPriority(activities: Activity[]): Activity[] {
  return activities
    .map((activity, index) => ({ activity, index }))
    .sort((a, b) => priorityOf(a.activity) - priorityOf(b.activity) || a.index - b.index)
    .map(({ activity }) => activity)
}

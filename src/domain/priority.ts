import type { Activity, AppData } from './types'

/** 10 is do first (what used to be ASAP), 1 is whenever. Listed as menus show them. */
export const PRIORITIES = [10, 9, 8, 7, 6, 5, 4, 3, 2, 1] as const
export const TOP_PRIORITY = 10
/** What 5 became when the scale was turned round, so everything kept its place. */
export const DEFAULT_PRIORITY = 6
/** For tooltips and labels. */
export const PRIORITY_HINT = 'Priority: 10 is do first, 1 is whenever'

/**
 * Priorities saved when 1 meant do first, turned round so 10 does: everything keeps its place in the
 * order. Done once; the data says so. For anything saved: the calendar, backups and the undo history.
 */
export function withHighPriorityFirst(data: AppData): AppData {
  if (data.highPriorityFirst) return data
  const turn = <T extends { priority?: number }>(entry: T): T =>
    typeof entry.priority === 'number' ? { ...entry, priority: 11 - clampPriority(entry.priority) } : entry
  return {
    ...data,
    ...(data.plan ? { plan: data.plan.map(turn) } : {}),
    ...(data.activities ? { activities: data.activities.map(turn) } : {}),
    highPriorityFirst: true,
  }
}

/** An activity's priority; older saves had an ASAP list (do first) and an Unscheduled one (the default). */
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
    .sort((a, b) => priorityOf(b.activity) - priorityOf(a.activity) || a.index - b.index)
    .map(({ activity }) => activity)
}

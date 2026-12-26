import type { Recurrence, RecurringTask } from './tasks'

export type Track = 'planned' | 'actual'

/**
 * Stored values keep their original names so saved calendars still load.
 * Shown to the user as Planned, Done and Cancelled. "In progress" is never chosen: an activity
 * is in progress while the clock is inside it (amber), and an old saved 'in_progress' loads as
 * planned. Plan rows still use it for a goal that is partly done.
 */
export type BlockStatus = 'open' | 'in_progress' | 'done' | 'skipped'

export const STATUS_OPTIONS: { value: BlockStatus; label: string }[] = [
  { value: 'open', label: 'Planned' },
  { value: 'done', label: 'Done' },
  { value: 'skipped', label: 'Cancelled' },
]

export type SnapMinutes = 5 | 10 | 15 | 30 | 60

export type ZoomLevel = 0 | 1 | 2 | 3
export type DayFit = 'whole' | 'threeQuarters'
/** Hours that fill the window at each fit. */
export const FIT_HOURS: Record<DayFit, number> = { whole: 24, threeQuarters: 18 }

/** Zoom steps, most zoomed out first: the whole day, three-quarters of it, then the four zoom levels. */
export const ZOOM_STEPS: readonly (DayFit | 0 | 1 | 2 | 3)[] = ['whole', 'threeQuarters', 0, 1, 2, 3]

export type BlockSource = 'manual' | 'parser' | 'coach' | 'sample' | 'log' | 'assistant'

export interface TimeBlock {
  id: string
  date: string
  track: Track
  title: string
  startMinutes: number
  durationMinutes: number
  status: BlockStatus
  plannedBlockId?: string
  /** The Plan item this activity carries out, if it came from the Plan tab. */
  planItemId?: string
  notes?: string
  /** The answer to “How can the experience be improved?” for this time; summed up in Insights. */
  improve?: string
  source: BlockSource
  createdAt: string
  updatedAt: string
  /** Set when it was ticked done while still on, so unticking can put everything back. */
  finishedEarly?: FinishedEarly
  /** Minutes added because it ran over its time (for Reflect). */
  overrunMinutes?: number
  /** Times it was moved for you: missed and rescheduled, or put off with Not now (for Reflect). */
  moves?: number
  /** Put there by its activity's repeat rule (not placed by hand). */
  repeated?: boolean
  /**
   * Fixed: its time is set (an appointment), so nothing moves it and it comes with a reminder.
   * false: provisional, by choice. Missing: provisional too, unless its title says otherwise.
   */
  fixed?: boolean
  /** Ticked because it was edited in the past, not by hand: moved to a time still to come, it's a plan again. */
  loggedByEdit?: boolean
}

export interface FinishedEarly {
  /** Its planned length before it was cut off at the tick. */
  durationMinutes: number
  /** Later split pieces that came off the calendar because it was finished. */
  removed: TimeBlock[]
  /** What was started in the freed time (a new block's id). */
  started?: string
  /** A missed activity pulled into the freed time, and where it was before. */
  moved?: { id: string; date: string; startMinutes: number }
}

export interface ReflectionAnswer {
  question: string
  answer: string
}

export interface DayReflection {
  date: string
  answers: ReflectionAnswer[]
  plannedMinutes: number
  actualMinutes: number
  completionRate: number
  savedAt: string
}

export interface AppSettings {
  zoom: ZoomLevel
  snapMinutes: SnapMinutes
  /** Set once saved settings have been moved to 5-minute steps, so a later choice of 10 sticks. */
  fiveMinuteSteps?: boolean
  /** Browser notifications when an activity starts and when one runs over. */
  reminders?: boolean
  /** Off: the app doesn't plan new days, file activities, start repeats or colour goals by itself. */
  automate?: boolean
  /** Zoomed out to fit hours to the window: all 24 ('whole') or 18 ('threeQuarters'); otherwise `zoom` applies. */
  fit?: DayFit
  /** Older saves: the whole-day button, now the 'whole' fit. */
  wholeDay?: boolean
}

/** Something to do that has not been given a time yet. */
export interface Activity {
  id: string
  title: string
  durationMinutes: number
  createdAt: string
  /** 10 (do first) to 1 (whenever). Older saves have `list` instead; see priorityOf. */
  priority?: number
  /** Older saves only: which list it waited in before lists became priorities. */
  list?: ActivityList
  /** The Plan item it came from, carried onto the calendar when it is scheduled. */
  planItemId?: string
}

/** Older saves only: the two lists that became do first and the default priority. */
export type ActivityList = 'asap' | 'unscheduled'

export interface AppData {
  version: 1
  /** Priorities run from 10 (do first) to 1. Missing: saved when 1 was do first, so they need turning round. */
  highPriorityFirst?: boolean
  blocks: TimeBlock[]
  reflections: Record<string, DayReflection>
  /** Repeating tasks. Optional so documents saved before tasks existed still load. */
  tasks?: RecurringTask[]
  /** Unscheduled activities waiting to be dragged onto the calendar. */
  activities?: Activity[]
  /** The Plan tab's tiers of activities. Optional so older saves still load. */
  plan?: PlanItem[]
  settings: AppSettings
  sampleSeeded: boolean
  sampleCleared: boolean
}

export interface DaySummary {
  date: string
  plannedMinutes: number
  actualMinutes: number
  plannedCount: number
  doneCount: number
  skippedCount: number
  openCount: number
  completionRate: number
  unplannedActualMinutes: number
  gapMinutes: number
}

export const SNAP_OPTIONS: SnapMinutes[] = [5, 10, 15, 30, 60]

export const DURATION_PRESETS = [5, 10, 15, 30, 60] as const

export const ZOOM_PX_PER_MINUTE = [1.5, 2.3, 3.4, 4.8] as const

export const DAY_MINUTES = 24 * 60

export const MIN_DURATION = 5

/** How deep the Plan goes: level 1 activities, their level 2 subtasks, and level 3 under those. */
export const MAX_PLAN_LEVEL = 3

/** One activity in the Plan tab. Its level comes from its parents; siblings keep `order`. */
export interface PlanItem {
  id: string
  title: string
  /** The level above it; null for a level 1 activity. */
  parentId: string | null
  order: number
  /** Length of this step; a parent with subtasks takes the total of its subtasks instead. */
  durationMinutes: number
  /** Ticked off in the Plan. Also done when every subtask is done or it is done on the calendar. */
  done: boolean
  createdAt: string
  /** 10 (do first) to 1 (whenever); orders level 1 activities in the Unscheduled list. */
  priority?: number
  /**
   * 'calendar': made for an activity added straight onto the calendar; it goes when that activity
   * is deleted. 'plan' (or missing): made in the Plan or list, and stays until removed there.
   */
  origin?: 'plan' | 'calendar'
  /** Repeats on the calendar: the rule, the day it counts from, and how far ahead repeats are filled in. */
  repeat?: PlanRepeat
  /** Its colour (hex). Anything without one takes its milestone's, then its goal's. */
  color?: string
  /** The emojis chosen for it, up to two; empty for none. Missing: picked from its title. */
  emoji?: string
  /** Its milestones or steps are done in order: each waits for the ones before it. */
  ordered?: boolean
}

export interface PlanRepeat {
  rule: Recurrence
  startDate: string
  filledThrough: string
}

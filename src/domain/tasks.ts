import { addDaysISO, createId, formatShortDate, parseISODate } from './time'

export type RepeatUnit = 'day' | 'week' | 'month'

export interface Recurrence {
  /** Repeat every N units; at least 1. */
  every: number
  unit: RepeatUnit
  /** For weekly tasks: days of the week, 0 = Sunday … 6 = Saturday. */
  weekdays: number[]
  /** How many times on each of its days; missing for once. */
  perDay?: number
  /** Start times for those, as minutes from midnight, when it has its own time on the calendar. */
  times?: number[]
}

export const MAX_PER_DAY = 12

export const timesPerDay = (rule: Recurrence) => Math.max(1, Math.min(MAX_PER_DAY, Math.round(rule.perDay ?? 1) || 1))

/** Which days to use for a number of days a week, spread out: 3 gives Monday, Wednesday and Friday. */
export function spreadWeekdays(days: number, onlyDay: number): number[] {
  if (days <= 1) return [onlyDay]
  return [[1, 4], [1, 3, 5], [1, 2, 4, 5], [1, 2, 3, 4, 5], [1, 2, 3, 4, 5, 6], [0, 1, 2, 3, 4, 5, 6]][Math.min(days, 7) - 2]
}

/** Days a week a rule covers, or null when it isn't counted by the week (every 3 days, monthly). */
export function daysPerWeek(rule: Recurrence): number | null {
  if (rule.every !== 1 || rule.unit === 'month') return null
  return rule.unit === 'day' ? 7 : Math.max(1, rule.weekdays.length)
}

export interface TaskCompletion {
  /** The day the task was ticked off. */
  date: string
  /** The due date that was ticked off, so an undo can restore it. */
  due: string
  /** How many times it was meant to be done that day, when more than once. */
  of?: number
}

export interface RecurringTask {
  id: string
  title: string
  notes?: string
  recurrence: Recurrence
  /** Time of day in minutes from midnight; untimed tasks sit in the all-day row. */
  time?: number
  /** First occurrence; anchors the schedule. */
  startDate: string
  nextDue: string
  completions: TaskCompletion[]
  createdAt: string
  updatedAt: string
}

export const WEEKDAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const
/** Day numbers (0 = Sunday) in the order weeks are shown: Monday first. */
export const MONDAY_FIRST: readonly number[] = [1, 2, 3, 4, 5, 6, 0]

const DAY_MS = 24 * 60 * 60 * 1000

function daysBetween(fromISO: string, toISO: string): number {
  return Math.round((parseISODate(toISO).getTime() - parseISODate(fromISO).getTime()) / DAY_MS)
}

function weekdayOf(iso: string): number {
  return parseISODate(iso).getDay()
}

export function normalizeRecurrence(recurrence: Recurrence, startDate: string): Recurrence {
  const every = Math.max(1, Math.min(365, Math.round(recurrence.every) || 1))
  const weekdays =
    recurrence.unit === 'week'
      ? [...new Set(recurrence.weekdays.filter((day) => day >= 0 && day <= 6))].sort()
      : []
  const perDay = timesPerDay(recurrence)
  const times = [...new Set(recurrence.times ?? [])].sort((a, b) => a - b)
  return {
    ...(perDay > 1 ? { perDay } : {}),
    ...(perDay > 1 && times.length === perDay ? { times } : {}),
    every,
    unit: recurrence.unit,
    weekdays: recurrence.unit === 'week' && weekdays.length === 0 ? [weekdayOf(startDate)] : weekdays,
  }
}

/** Whether `iso` is a scheduled day for a task that starts on `startDate`. */
export function occursOn(recurrence: Recurrence, startDate: string, iso: string): boolean {
  const offset = daysBetween(startDate, iso)
  if (offset < 0) return false
  const rule = normalizeRecurrence(recurrence, startDate)

  if (rule.unit === 'day') return offset % rule.every === 0

  if (rule.unit === 'week') {
    if (!rule.weekdays.includes(weekdayOf(iso))) return false
    const weekStart = addDaysISO(startDate, -weekdayOf(startDate))
    const weeks = Math.floor(daysBetween(weekStart, iso) / 7)
    return weeks % rule.every === 0
  }

  const start = parseISODate(startDate)
  const date = parseISODate(iso)
  const months = (date.getFullYear() - start.getFullYear()) * 12 + date.getMonth() - start.getMonth()
  if (months % rule.every !== 0) return false
  const lastDay = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate()
  return date.getDate() === Math.min(start.getDate(), lastDay)
}

/** First scheduled day strictly after `afterISO`. */
export function nextOccurrenceAfter(recurrence: Recurrence, startDate: string, afterISO: string): string {
  let candidate = addDaysISO(afterISO, 1)
  if (daysBetween(candidate, startDate) > 0) candidate = startDate
  // Long enough for "every 12 months"; the loop exits on the first match.
  for (let step = 0; step < 366 * 13; step += 1) {
    if (occursOn(recurrence, startDate, candidate)) return candidate
    candidate = addDaysISO(candidate, 1)
  }
  return candidate
}

/** First scheduled day on or after `startDate`. */
export function firstOccurrence(recurrence: Recurrence, startDate: string): string {
  return nextOccurrenceAfter(recurrence, startDate, addDaysISO(startDate, -1))
}

export function createTask(
  input: { title: string; notes?: string; recurrence: Recurrence; startDate: string; time?: number },
  now = new Date(),
): RecurringTask {
  const recurrence = normalizeRecurrence(input.recurrence, input.startDate)
  const stamp = now.toISOString()
  return {
    id: createId(),
    title: input.title.trim(),
    notes: input.notes,
    time: input.time,
    recurrence,
    startDate: input.startDate,
    nextDue: firstOccurrence(recurrence, input.startDate),
    completions: [],
    createdAt: stamp,
    updatedAt: stamp,
  }
}

/** Apply edits; a schedule change recomputes the next due date from today. */
export function patchTask(
  task: RecurringTask,
  patch: Partial<Pick<RecurringTask, 'title' | 'notes' | 'recurrence' | 'startDate' | 'time'>>,
  today: string,
  now = new Date(),
): RecurringTask {
  const startDate = patch.startDate ?? task.startDate
  const recurrence = normalizeRecurrence(patch.recurrence ?? task.recurrence, startDate)
  const scheduleChanged = patch.recurrence !== undefined || patch.startDate !== undefined
  const from = daysBetween(today, startDate) > 0 ? startDate : today
  let nextDue = task.nextDue
  if (scheduleChanged) {
    nextDue = nextOccurrenceAfter(recurrence, startDate, addDaysISO(from, -1))
    // Fewer times a day than are done already: that day is finished.
    if (timesPerDay(task.recurrence) > 1 && doneFor(task, nextDue) >= timesPerDay(recurrence)) nextDue = nextOccurrenceAfter(recurrence, startDate, nextDue)
  }
  return {
    ...task,
    ...patch,
    title: patch.title === undefined ? task.title : patch.title.trim() || task.title,
    startDate,
    recurrence,
    nextDue,
    updatedAt: now.toISOString(),
  }
}

const doneFor = (task: RecurringTask, due: string) => task.completions.filter((item) => item.due === due).length

/**
 * The day being worked on, and how many times it's done. Each day counts by itself: with several times
 * a day, what was left yesterday doesn't carry over into today.
 */
export function dayProgress(task: RecurringTask, today: string): { due: string; done: number; of: number } {
  const of = timesPerDay(task.recurrence)
  const due = of > 1 && task.nextDue < today && occursOn(task.recurrence, task.startDate, today) ? today : task.nextDue
  return { due, done: doneFor(task, due), of }
}

/** Times done this week (Monday to Sunday), and how many it's meant to be. */
export function weekProgress(task: RecurringTask, today: string): { done: number; of: number } {
  const monday = addDaysISO(today, -((weekdayOf(today) + 6) % 7))
  const week = Array.from({ length: 7 }, (_, index) => addDaysISO(monday, index))
  return {
    done: task.completions.filter((item) => week.includes(item.date)).length,
    of: week.filter((day) => occursOn(task.recurrence, task.startDate, day)).length * timesPerDay(task.recurrence),
  }
}

/** Tick off the current occurrence and, once it's been done enough times that day, roll forward to the next one after today. */
export function completeTask(task: RecurringTask, today: string, now = new Date()): RecurringTask {
  const { due, done, of } = dayProgress(task, today)
  if (of > 1) {
    const finished = done + 1 >= of
    return {
      ...task,
      completions: [...task.completions, { date: today, due, of }],
      nextDue: finished ? nextOccurrenceAfter(task.recurrence, task.startDate, due > today ? due : today) : due,
      updatedAt: now.toISOString(),
    }
  }
  const after = daysBetween(today, task.nextDue) > 0 ? task.nextDue : today
  return {
    ...task,
    completions: [...task.completions, { date: today, due: task.nextDue }],
    nextDue: nextOccurrenceAfter(task.recurrence, task.startDate, after),
    updatedAt: now.toISOString(),
  }
}

export function undoLastCompletion(task: RecurringTask, now = new Date()): RecurringTask {
  const last = task.completions.at(-1)
  if (!last) return task
  return {
    ...task,
    completions: task.completions.slice(0, -1),
    nextDue: last.due,
    updatedAt: now.toISOString(),
  }
}

export function describeRecurrence(recurrence: Recurrence, startDate: string): string {
  const rule = normalizeRecurrence(recurrence, startDate)
  const n = rule.every
  if (rule.perDay) {
    const days = describeRecurrence({ ...rule, perDay: undefined, times: undefined }, startDate)
    const count = `${rule.perDay}× a day`
    return days === 'Daily' ? count : `${count}, ${days[0].toLowerCase()}${days.slice(1)}`
  }
  if (rule.unit === 'day') return n === 1 ? 'Daily' : `Every ${n} days`
  if (rule.unit === 'week') {
    const days =
      rule.weekdays.length === 7
        ? 'every day'
        : rule.weekdays.join() === '1,2,3,4,5'
          ? 'weekdays'
          : [...rule.weekdays].sort((a, b) => MONDAY_FIRST.indexOf(a) - MONDAY_FIRST.indexOf(b)).map((day) => WEEKDAY_LABELS[day]).join(', ')
    return n === 1 ? `Weekly on ${days}` : `Every ${n} weeks on ${days}`
  }
  const day = parseISODate(startDate).getDate()
  return n === 1 ? `Monthly on day ${day}` : `Every ${n} months on day ${day}`
}

export type DueTone = 'overdue' | 'today' | 'soon' | 'later'

export function describeDue(nextDue: string, today: string): { label: string; tone: DueTone } {
  const diff = daysBetween(today, nextDue)
  if (diff < 0) return { label: diff === -1 ? 'Yesterday' : formatShortDate(nextDue), tone: 'overdue' }
  if (diff === 0) return { label: 'Today', tone: 'today' }
  if (diff === 1) return { label: 'Tomorrow', tone: 'soon' }
  return { label: formatShortDate(nextDue), tone: diff < 7 ? 'soon' : 'later' }
}

export interface TaskOnDate {
  task: RecurringTask
  done: boolean
  /** True when ticking this entry changes the task: the current occurrence, or the latest completion. */
  actionable: boolean
  /** With several times a day: how many are done that day. */
  progress?: { done: number; of: number }
}

/**
 * Task occurrences to draw on `date`: completed ones (greyed out), the current
 * occurrence, anything overdue when `date` is today, and projected future repeats.
 */
export function tasksForDate(tasks: RecurringTask[], date: string, today: string): TaskOnDate[] {
  const result: TaskOnDate[] = []
  for (const task of tasks) {
    const completionIndex = task.completions.findLastIndex((item) => item.due === date)
    const count = doneFor(task, date)
    const meant = task.completions[completionIndex]?.of ?? 1
    const of = timesPerDay(task.recurrence)
    // Under way: some of that day's times are done, and it's still the one due.
    const underWay = of > 1 && task.nextDue === date
    if (completionIndex !== -1 && !underWay) {
      result.push({ task, done: count >= meant, actionable: completionIndex === task.completions.length - 1, ...(meant > 1 ? { progress: { done: count, of: meant } } : {}) })
      continue
    }
    const current = task.nextDue === date || (date === today && task.nextDue < today)
    if (current) {
      result.push({ task, done: false, actionable: true, ...(of > 1 ? { progress: { done: count, of } } : {}) })
    } else if (date > task.nextDue && occursOn(task.recurrence, task.startDate, date)) {
      result.push({ task, done: false, actionable: false })
    }
  }
  return result.sort((a, b) => (a.task.time ?? -1) - (b.task.time ?? -1) || a.task.title.localeCompare(b.task.title))
}

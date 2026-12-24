/**
 * What the app has already done by itself, so it never does the same thing twice: once undone (or
 * changed by hand) it stays that way. Kept apart from the calendar so undoing doesn't forget it.
 */
const DONE_KEY = 'daylisted.automated'
const DAY_KEY = 'daylisted.day'
const LIMIT = 2000

export function loadAutomated(): Set<string> {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(DONE_KEY) ?? '[]')
    return new Set(Array.isArray(saved) ? saved.filter((key): key is string => typeof key === 'string') : [])
  } catch {
    return new Set()
  }
}

export function saveAutomated(keys: Set<string>): void {
  try {
    localStorage.setItem(DONE_KEY, JSON.stringify([...keys].slice(-LIMIT)))
  } catch {
    // Full or blocked storage: it is only remembered until the page closes.
  }
}

/** The last day the app was started on, to notice a new one. */
export const lastDay = (): string | null => localStorage.getItem(DAY_KEY)
export const saveLastDay = (iso: string): void => localStorage.setItem(DAY_KEY, iso)

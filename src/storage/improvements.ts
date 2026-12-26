import type { Improvement } from '../domain/improve'

/** An AI summary and the answers it was made from (see ImproveActivity.signature). */
export interface SavedImprovement extends Improvement {
  from: string
}

const KEY = 'daylisted.improvements'

/** Kept apart from the calendar, so ⌘Z never undoes a summary and has it made again. */
export function loadImprovements(): Record<string, SavedImprovement> {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}')
    if (!parsed || typeof parsed !== 'object') return {}
    return Object.fromEntries(
      Object.entries(parsed as Record<string, SavedImprovement>).filter(
        ([, entry]) => typeof entry?.from === 'string' && typeof entry.summary === 'string' && Array.isArray(entry.tips),
      ),
    )
  } catch {
    return {}
  }
}

export function saveImprovements(saved: Record<string, SavedImprovement>): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(saved))
  } catch {
    // Storage full: they are made again next time.
  }
}

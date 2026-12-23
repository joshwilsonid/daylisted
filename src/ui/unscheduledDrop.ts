/**
 * Calendar activities are dragged with pointer events, not the browser's drag-and-drop, so the
 * Unscheduled list is found by position. The list marks itself with data-unscheduled-drop, and
 * each row with data-priority, so a drop on a row takes that row's priority.
 */
export interface UnscheduledSpot {
  zone: HTMLElement
  priority: number | undefined
}

export function unscheduledSpotAt(x: number, y: number): UnscheduledSpot | null {
  const under = document.elementFromPoint(x, y)
  const zone = under?.closest<HTMLElement>('[data-unscheduled-drop]')
  if (!zone) return null
  const row = under?.closest<HTMLElement>('[data-priority]')
  const priority = row ? Number(row.dataset.priority) : undefined
  return { zone, priority: Number.isFinite(priority) ? priority : undefined }
}

/** Light up the list (and the row) the activity would land on; clear it when the pointer leaves. */
export function markUnscheduledSpot(spot: UnscheduledSpot | null): void {
  for (const element of document.querySelectorAll('[data-drop-active]')) element.removeAttribute('data-drop-active')
  if (!spot) return
  spot.zone.setAttribute('data-drop-active', '')
}

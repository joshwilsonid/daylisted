/** MIME type set on drag data when a Plan item is dragged. */
export const PLAN_MIME = 'application/x-daylisted-plan'

export interface DraggedPlanItem {
  id: string
  title: string
  /** Total length of the steps that would go on the calendar. */
  durationMinutes: number
}

/**
 * Browsers hide drag data until drop, so drop targets read the dragged Plan item
 * from here to draw previews and to refuse drops that would go past level 3.
 */
export const planDrag: { current: DraggedPlanItem | null } = { current: null }

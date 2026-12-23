import type { Activity } from '../domain/types'

/** MIME type set on drag data when an activity is dragged from the sidebar. */
export const ACTIVITY_MIME = 'application/x-daylisted-activity'

/**
 * Browsers hide drag data until drop, so the timeline reads the dragged
 * activity from here to draw a preview of its length while hovering.
 */
export const activityDrag: { current: Activity | null } = { current: null }

import { ZOOM_STEPS } from '../domain/types'
import type { CalendarController } from '../state/useCalendar'

/** How much of the day fits on screen, in words: "Whole day", "¾ day", "8 hours", "2½ hours". */
function zoomLabel(step: number, hoursShown: number): string {
  const at = ZOOM_STEPS[step]
  if (at === 'whole') return 'Whole day'
  if (at === 'threeQuarters') return '¾ day'
  const halves = Math.max(1, Math.round(hoursShown * 2))
  const whole = Math.floor(halves / 2)
  return `${whole || ''}${halves % 2 ? '½' : ''} hours`
}

/**
 * Zoom, on the calendar itself: − shows more of the day, + shows less, bigger. The label says how
 * much of the day is on screen. Also: the − and = keys, or pinch on a trackpad.
 */
export function ZoomControl({ calendar, hoursShown }: { calendar: CalendarController; hoursShown: number }) {
  const step = calendar.zoomStep
  const label = zoomLabel(step, hoursShown)
  const button =
    'grid h-9 w-9 place-items-center rounded-full text-lg leading-none text-ink hover:bg-raised-hover disabled:cursor-default disabled:text-muted/50 disabled:hover:bg-transparent'
  return (
    <div className="flex items-center gap-0.5 rounded-full border border-line bg-surface p-0.5" role="group" aria-label="Zoom" data-testid="zoom-control">
      <button
        type="button"
        className={button}
        onClick={() => calendar.zoomBy(-1)}
        disabled={step === 0}
        aria-label="Zoom out: show more of the day"
        title="Zoom out (−)"
        data-testid="zoom-out"
      >
        −
      </button>
      <span className="min-w-[5.5rem] text-center text-sm tabular-nums text-ink" aria-live="polite" data-testid="zoom-level">
        {label}
      </span>
      <button
        type="button"
        className={button}
        onClick={() => calendar.zoomBy(1)}
        disabled={step === ZOOM_STEPS.length - 1}
        aria-label="Zoom in: show less of the day, bigger"
        title="Zoom in (=)"
        data-testid="zoom-in"
      >
        +
      </button>
    </div>
  )
}

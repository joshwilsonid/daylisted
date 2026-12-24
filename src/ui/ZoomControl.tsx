import { ZOOM_PX_PER_MINUTE, ZOOM_STEPS } from '../domain/types'
import type { CalendarController } from '../state/useCalendar'

/** How much of the day fits on screen, in words: "Whole day", "¾ day", "8 hours", "2½ hours". */
function zoomLabel(at: (typeof ZOOM_STEPS)[number], height: number): string {
  if (at === 'whole') return 'Whole day'
  if (at === 'threeQuarters') return '¾ day'
  const hoursShown = (height || 700) / (ZOOM_PX_PER_MINUTE[at] * 60)
  const halves = Math.max(1, Math.round(hoursShown * 2))
  const whole = Math.floor(halves / 2)
  return `${whole || ''}${halves % 2 ? '½' : ''} ${halves > 2 ? 'hours' : 'hour'}`
}

/**
 * Zoom, on the calendar itself: − shows more of the day, + shows less, bigger, and the dropdown
 * between them says how much of the day is on screen and jumps to any level. Also: the − and = keys, or pinch on a trackpad.
 */
export function ZoomControl({ calendar, height }: { calendar: CalendarController; height: number }) {
  const step = calendar.zoomStep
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
      <span className="relative flex items-center rounded-full hover:bg-raised-hover">
        <select
          className="h-9 min-w-[7rem] cursor-pointer appearance-none rounded-full bg-transparent pr-7 pl-3 text-sm tabular-nums text-ink"
          value={step}
          onChange={(event) => {
            calendar.zoomBy(Number(event.target.value) - step)
            // Hand the keyboard back to the calendar's shortcuts.
            event.target.blur()
          }}
          aria-label="Zoom level"
          title="How much of the day to show"
          data-testid="zoom-level"
        >
          {ZOOM_STEPS.map((at, index) => (
            <option key={at} value={index} className="bg-raised text-ink">
              {zoomLabel(at, height)}
            </option>
          ))}
        </select>
        <span aria-hidden className="pointer-events-none absolute right-3 text-[10px] text-muted">
          ▾
        </span>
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

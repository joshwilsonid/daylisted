import { formatLongDate } from '../domain/time'
import { SNAP_OPTIONS, type SnapMinutes, type ZoomLevel } from '../domain/types'
import type { CalendarController } from '../state/useCalendar'

interface HeaderBarProps {
  calendar: CalendarController
  mode: 'day' | 'reflect'
  onModeChange: (mode: 'day' | 'reflect') => void
}

export function HeaderBar({ calendar, mode, onModeChange }: HeaderBarProps) {
  const zoom = calendar.data.settings.zoom
  const snap = calendar.data.settings.snapMinutes

  return (
    <header className="flex flex-wrap items-center gap-3 border-b border-line bg-surface px-4 py-3">
      <div className="mr-2 flex items-center gap-2">
        <div className="grid h-8 w-8 place-items-center rounded-lg bg-ink text-[11px] font-semibold tracking-wide text-surface">
          Ds
        </div>
        <div>
          <div className="text-sm font-semibold tracking-tight">Daylisted</div>
          <div className="text-[11px] text-muted">Planned vs actual</div>
        </div>
      </div>

      <div className="flex items-center gap-1 rounded-full border border-line bg-paper p-1">
        <button type="button" className="rounded-full px-2 py-1 text-sm hover:bg-surface" onClick={calendar.goPrev} aria-label="Previous day">
          ‹
        </button>
        <div className="min-w-52 px-2 text-center text-sm font-medium">{formatLongDate(calendar.date)}</div>
        <button type="button" className="rounded-full px-2 py-1 text-sm hover:bg-surface" onClick={calendar.goNext} aria-label="Next day">
          ›
        </button>
      </div>

      <button
        type="button"
        className="rounded-full border border-line bg-paper px-3 py-1.5 text-sm hover:bg-white"
        onClick={calendar.goToday}
      >
        Today
      </button>

      <div className="ml-auto flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-2 text-xs text-muted">
          Snap
          <select
            className="rounded-md border border-line bg-paper px-2 py-1 text-sm text-ink"
            value={snap}
            onChange={(event) => calendar.setSnap(Number(event.target.value) as SnapMinutes)}
            data-testid="snap-select"
          >
            {SNAP_OPTIONS.map((option) => (
              <option key={option} value={option}>
                {option}m
              </option>
            ))}
          </select>
        </label>

        <div className="flex items-center gap-1 rounded-full border border-line bg-paper p-1">
          <button
            type="button"
            className="rounded-full px-2 py-1 text-sm disabled:opacity-40"
            onClick={() => calendar.setZoom(Math.max(0, zoom - 1) as ZoomLevel)}
            disabled={zoom === 0}
            aria-label="Zoom out"
          >
            −
          </button>
          <span className="px-1 font-mono text-xs text-muted">Zoom</span>
          <button
            type="button"
            className="rounded-full px-2 py-1 text-sm disabled:opacity-40"
            onClick={() => calendar.setZoom(Math.min(3, zoom + 1) as ZoomLevel)}
            disabled={zoom === 3}
            aria-label="Zoom in"
          >
            +
          </button>
        </div>

        <button
          type="button"
          className={`rounded-full px-3 py-1.5 text-sm ${mode === 'day' ? 'bg-ink text-surface' : 'border border-line bg-paper'}`}
          onClick={() => onModeChange('day')}
        >
          Day
        </button>
        <button
          type="button"
          className={`rounded-full px-3 py-1.5 text-sm ${mode === 'reflect' ? 'bg-ink text-surface' : 'border border-line bg-paper'}`}
          onClick={() => onModeChange('reflect')}
          data-testid="reflect-mode"
        >
          Reflect
        </button>

        {calendar.hasSample ? (
          <button
            type="button"
            className="rounded-full border border-line px-3 py-1.5 text-sm text-muted hover:bg-paper"
            onClick={calendar.clearSample}
            data-testid="clear-sample"
          >
            Clear sample
          </button>
        ) : (
          <button
            type="button"
            className="rounded-full border border-line px-3 py-1.5 text-sm text-muted hover:bg-paper"
            onClick={calendar.restoreSample}
          >
            Load sample
          </button>
        )}
      </div>
    </header>
  )
}

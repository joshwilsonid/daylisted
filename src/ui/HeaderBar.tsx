import { useEffect, useRef, useState, type ReactNode } from 'react'
import { parseISODate } from '../domain/time'
import type { ZoomLevel } from '../domain/types'
import type { CalendarController } from '../state/useCalendar'

export type AppMode = 'day' | 'plan' | 'tasks' | 'reflect'

interface HeaderBarProps {
  calendar: CalendarController
  mode: AppMode
  onModeChange: (mode: AppMode) => void
  onToggleSidebar: () => void
}

const MODES: { id: AppMode; label: string }[] = [
  { id: 'reflect', label: 'Reflect' },
  { id: 'day', label: 'Do' },
  { id: 'plan', label: 'Plan' },
]

function formatHeading(iso: string): string {
  return parseISODate(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })
}

export function HeaderBar({ calendar, mode, onModeChange, onToggleSidebar }: HeaderBarProps) {
  return (
    <header className="relative flex items-center gap-2 bg-paper px-3 py-2.5">
      <button
        type="button"
        className="grid h-11 w-11 place-items-center rounded-full text-ink hover:bg-raised"
        onClick={onToggleSidebar}
        aria-label="Toggle sidebar"
        data-testid="toggle-sidebar"
      >
        <MenuIcon />
      </button>

      <div className="mr-6 flex items-center gap-2.5">
        <span className="text-[22px] tracking-tight text-ink">Daylisted</span>
      </div>

      <button
        type="button"
        className="rounded-full border border-[#5f6368] px-5 py-2 text-sm font-medium text-ink hover:bg-raised"
        onClick={calendar.goToday}
      >
        Today
      </button>
      <div className="flex items-center">
        <IconButton label="Previous day" onClick={calendar.goPrev}>
          <ChevronIcon direction="left" />
        </IconButton>
        <IconButton label="Next day" onClick={calendar.goNext}>
          <ChevronIcon direction="right" />
        </IconButton>
      </div>
      <h1 className="ml-2 truncate text-[22px] font-normal text-ink" data-testid="header-date">
        {formatHeading(calendar.date)}
      </h1>
      {/* The time sits on its own, centred across the page. */}
      <div className="pointer-events-none absolute inset-x-0 flex justify-center">
        <Clock />
      </div>

      <div className="ml-auto flex items-center gap-2">
        <div className="flex rounded-full border border-[#5f6368] p-0.5" role="tablist" aria-label="View">
          {MODES.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={mode === item.id}
              className={`flex items-center gap-1.5 rounded-full px-4 py-1.5 text-sm font-medium ${
                mode === item.id ? 'bg-accent text-accent-ink' : 'text-ink hover:bg-raised'
              }`}
              onClick={() => onModeChange(item.id)}
              data-testid={item.id === 'day' ? 'day-mode' : `${item.id}-mode`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <SettingsMenu calendar={calendar} />
      </div>
    </header>
  )
}

function SettingsMenu({ calendar }: { calendar: CalendarController }) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const zoom = calendar.data.settings.zoom

  useEffect(() => {
    if (!open) return
    const close = (event: PointerEvent) => {
      if (!(event.target instanceof Node) || !rootRef.current?.contains(event.target)) setOpen(false)
    }
    window.addEventListener('pointerdown', close)
    return () => window.removeEventListener('pointerdown', close)
  }, [open])

  return (
    <div className="relative" ref={rootRef}>
      <IconButton label="Settings" onClick={() => setOpen((value) => !value)}>
        <GearIcon />
      </IconButton>
      {open ? (
        <div className="absolute top-12 right-0 z-40 w-64 rounded-2xl border border-line bg-raised p-3 text-sm shadow-2xl">
          <div className="flex items-center justify-between py-1.5">
            <span>Zoom</span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                className="h-7 w-7 rounded-full border border-line disabled:opacity-40"
                onClick={() => calendar.setZoom(Math.max(0, zoom - 1) as ZoomLevel)}
                disabled={zoom === 0}
                aria-label="Zoom out"
              >
                −
              </button>
              <span className="w-6 text-center font-mono text-xs text-muted">{zoom + 1}</span>
              <button
                type="button"
                className="h-7 w-7 rounded-full border border-line disabled:opacity-40"
                onClick={() => calendar.setZoom(Math.min(3, zoom + 1) as ZoomLevel)}
                disabled={zoom === 3}
                aria-label="Zoom in"
              >
                +
              </button>
            </div>
          </div>
          <div className="mt-2 border-t border-line pt-2">
            {calendar.hasSample ? (
              <button
                type="button"
                className="w-full rounded-lg px-2 py-1.5 text-left text-muted hover:bg-surface"
                onClick={calendar.clearSample}
                data-testid="clear-sample"
              >
                Clear sample day
              </button>
            ) : (
              <button
                type="button"
                className="w-full rounded-lg px-2 py-1.5 text-left text-muted hover:bg-surface"
                onClick={calendar.restoreSample}
              >
                Load sample day
              </button>
            )}
          </div>
        </div>
      ) : null}
    </div>
  )
}

function IconButton({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      className="grid h-10 w-10 place-items-center rounded-full text-ink hover:bg-raised"
      onClick={onClick}
      aria-label={label}
    >
      {children}
    </button>
  )
}

function MenuIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M3 6h18M3 12h18M3 18h18" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  )
}

export function ChevronIcon({ direction, size = 20 }: { direction: 'left' | 'right' | 'up' | 'down'; size?: number }) {
  const rotate = { left: 180, right: 0, up: -90, down: 90 }[direction]
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" style={{ transform: `rotate(${rotate}deg)` }}>
      <path d="m9 6 6 6-6 6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function GearIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="3" stroke="currentColor" strokeWidth="1.8" />
      <path
        d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z"
        stroke="currentColor"
        strokeWidth="1.6"
      />
    </svg>
  )
}

/** The current time, updated on the minute. */
function Clock() {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    let timer = 0
    const tick = () => {
      const current = new Date()
      setNow(current)
      timer = window.setTimeout(tick, 60_000 - current.getSeconds() * 1000 - current.getMilliseconds() + 50)
    }
    timer = window.setTimeout(tick, 60_000 - now.getSeconds() * 1000 - now.getMilliseconds() + 50)
    return () => window.clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  // Always show the minutes, in the app's style: "8:31am", "9:00pm".
  const hours = now.getHours()
  const label = `${hours % 12 === 0 ? 12 : hours % 12}:${String(now.getMinutes()).padStart(2, '0')}${hours >= 12 ? 'pm' : 'am'}`
  return (
    <time
      className="shrink-0 rounded-full bg-status-doing/15 px-3 py-1 text-[15px] font-medium tabular-nums text-status-doing"
      dateTime={now.toISOString()}
      title="Current time"
      data-testid="header-clock"
    >
      {label}
    </time>
  )
}

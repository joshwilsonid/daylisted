import { useEffect, useRef, useState, type ReactNode } from 'react'
import { toICS } from '../domain/ics'
import { addDaysISO, parseISODate, weekStart } from '../domain/time'
import { parseBackup } from '../storage/localStorageAdapter'
import type { DayFit, ZoomLevel } from '../domain/types'
import type { CalendarController } from '../state/useCalendar'

export type AppMode = 'day' | 'plan' | 'tasks' | 'reflect'

interface HeaderBarProps {
  calendar: CalendarController
  mode: AppMode
  onModeChange: (mode: AppMode) => void
  onToggleSidebar: () => void
  onHelp: () => void
  week: boolean
  onWeekChange: (week: boolean) => void
}

const MODES: { id: AppMode; label: string }[] = [
  { id: 'reflect', label: 'Reflect' },
  { id: 'day', label: 'Do' },
  { id: 'plan', label: 'Plan' },
]

/** 21 – 27 Dec 2026, Monday to Sunday (short months, so it fits beside the clock). */
function formatWeek(iso: string): string {
  const monday = weekStart(iso)
  const first = parseISODate(monday)
  const last = parseISODate(addDaysISO(monday, 6))
  const end = last.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
  const start = first.toLocaleDateString(
    undefined,
    first.getFullYear() !== last.getFullYear()
      ? { day: 'numeric', month: 'short', year: 'numeric' }
      : first.getMonth() === last.getMonth()
        ? { day: 'numeric' }
        : { day: 'numeric', month: 'short' },
  )
  return `${start} – ${end}`
}

function formatHeading(iso: string): string {
  return parseISODate(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })
}

export function HeaderBar({ calendar, mode, onModeChange, onToggleSidebar, onHelp, week, onWeekChange }: HeaderBarProps) {
  const weekly = week && mode === 'day'
  const step = (days: number) => calendar.setDate(addDaysISO(calendar.date, weekly ? days * 7 : days))
  return (
    // Left, centre (the clock) and right each get their own space, so nothing runs into the clock:
    // a long date shortens instead. On small screens the clock hides and it's a plain row.
    <header className="relative flex items-center gap-2 bg-paper px-3 py-2.5 lg:grid lg:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]">
      <div className="flex min-w-0 items-center gap-2 [&>*]:shrink-0 [&>h1]:shrink">
        <button
          type="button"
          className="grid h-11 w-11 place-items-center rounded-full text-ink hover:bg-raised"
          onClick={onToggleSidebar}
          aria-label="Toggle sidebar"
          data-testid="toggle-sidebar"
        >
          <MenuIcon />
        </button>

        <div className="mr-4 hidden items-center gap-2.5 2xl:flex">
          <span className="text-[22px] tracking-tight text-ink">Daylisted</span>
        </div>

        <button
          type="button"
          className="hidden rounded-full border border-[#5f6368] px-5 py-2 text-sm font-medium text-ink hover:bg-raised sm:block"
          onClick={calendar.goToday}
        >
          Today
        </button>
        <div className="flex items-center">
          <IconButton label={weekly ? 'Previous week' : 'Previous day'} onClick={() => step(-1)}>
            <ChevronIcon direction="left" />
          </IconButton>
          <IconButton label={weekly ? 'Next week' : 'Next day'} onClick={() => step(1)}>
            <ChevronIcon direction="right" />
          </IconButton>
        </div>
        <h1 className="ml-1 min-w-0 truncate text-lg font-normal text-ink xl:text-[22px]" data-testid="header-date">
          {weekly ? formatWeek(calendar.date) : formatHeading(calendar.date)}
        </h1>
        {mode === 'day' ? (
          <div className="ml-2 hidden rounded-full border border-[#5f6368] p-0.5 text-sm sm:flex" role="tablist" aria-label="Calendar view">
            {(
              [
                [false, 'Day'],
                [true, 'Week'],
              ] as const
            ).map(([value, label]) => (
              <button
                key={label}
                type="button"
                role="tab"
                aria-selected={week === value}
                className={`rounded-full px-3 py-1 ${week === value ? 'bg-raised font-medium text-ink' : 'text-muted hover:text-ink'}`}
                onClick={() => onWeekChange(value)}
                title={`${label} view (W)`}
                data-testid={`view-${label.toLowerCase()}`}
              >
                {label}
              </button>
            ))}
          </div>
        ) : null}
      </div>
      {/* The time sits on its own, centred across the page. */}
      <div className="pointer-events-none hidden justify-center px-3 lg:flex">
        <Clock />
      </div>

      <div className="ml-auto flex items-center justify-end gap-2">
        <div className="flex rounded-full border border-[#5f6368] p-0.5" role="tablist" aria-label="View">
          {MODES.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={mode === item.id}
              className={`flex items-center gap-1.5 rounded-full px-2.5 py-1.5 text-sm font-medium sm:px-4 ${
                mode === item.id ? 'bg-accent text-accent-ink' : 'text-ink hover:bg-raised'
              }`}
              onClick={() => onModeChange(item.id)}
              data-testid={item.id === 'day' ? 'day-mode' : `${item.id}-mode`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <IconButton label="Keyboard shortcuts and tips (?)" onClick={onHelp}>
          <span className="text-lg font-medium" aria-hidden>
            ?
          </span>
        </IconButton>
        <SettingsMenu calendar={calendar} />
      </div>
    </header>
  )
}

function SettingsMenu({ calendar }: { calendar: CalendarController }) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  // Zoom steps, most zoomed out first: the whole day, three-quarters of it, then the four zoom levels.
  const steps: (DayFit | ZoomLevel)[] = ['whole', 'threeQuarters', 0, 1, 2, 3]
  const settings = calendar.data.settings
  const current = steps.indexOf(settings.fit ?? (settings.wholeDay ? 'whole' : settings.zoom))
  const goTo = (index: number) => {
    const step = steps[Math.max(0, Math.min(steps.length - 1, index))]
    if (typeof step === 'number') calendar.setZoom(step)
    else calendar.setFit(step)
  }
  const stepLabel = (step: DayFit | ZoomLevel) => (step === 'whole' ? 'Whole day' : step === 'threeQuarters' ? '¾ day' : String(step + 1))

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
        <div className="absolute top-12 right-0 z-[90] w-64 rounded-2xl border border-line bg-raised p-3 text-sm shadow-2xl">
          <div className="flex items-center justify-between py-1.5">
            <span>Zoom</span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                className="h-7 w-7 rounded-full border border-line disabled:opacity-40"
                onClick={() => goTo(current - 1)}
                disabled={current === 0}
                aria-label="Zoom out"
              >
                −
              </button>
              <span className="min-w-[4.5rem] text-center text-xs text-muted" data-testid="zoom-level">
                {stepLabel(steps[current])}
              </span>
              <button
                type="button"
                className="h-7 w-7 rounded-full border border-line disabled:opacity-40"
                onClick={() => goTo(current + 1)}
                disabled={current === steps.length - 1}
                aria-label="Zoom in"
              >
                +
              </button>
            </div>
          </div>
          <label className="flex items-center justify-between py-1.5">
            <span>Reminders</span>
            <input
              type="checkbox"
              className="h-4 w-4 accent-[var(--color-accent)]"
              checked={Boolean(calendar.data.settings.reminders)}
              onChange={async (event) => {
                const on = event.target.checked
                if (on && 'Notification' in window && Notification.permission !== 'granted') {
                  const answer = await Notification.requestPermission()
                  if (answer !== 'granted') {
                    calendar.setReminders(false)
                    return
                  }
                }
                calendar.setReminders(on)
              }}
              data-testid="reminders"
            />
          </label>
          <div className="mt-2 space-y-0.5 border-t border-line pt-2">
            <MenuButton
              onClick={() => download(`daylisted-backup-${calendar.today}.json`, JSON.stringify(calendar.data, null, 1), 'application/json')}
              testId="backup"
            >
              Back up (download a file)
            </MenuButton>
            <MenuButton onClick={() => fileRef.current?.click()} testId="restore">
              Restore from a backup…
            </MenuButton>
            <MenuButton
              onClick={() => download(`daylisted-${calendar.today}.ics`, toICS(calendar.data.blocks, addDaysISO(calendar.today, -30)), 'text/calendar')}
              testId="export-ics"
            >
              Export to Google / Apple Calendar (.ics)
            </MenuButton>
            <input
              ref={fileRef}
              type="file"
              accept=".json,application/json"
              className="hidden"
              data-testid="restore-file"
              onChange={async (event) => {
                const file = event.target.files?.[0]
                event.target.value = ''
                if (!file) return
                const backup = parseBackup(await file.text())
                if (!backup) {
                  window.alert('That file isn’t a Daylisted backup.')
                  return
                }
                if (window.confirm(`Replace everything with this backup (${backup.blocks.length} activities)? ⌘Z undoes it.`)) {
                  calendar.importData(backup)
                  setOpen(false)
                }
              }}
            />
          </div>
          <div className="mt-2 border-t border-line pt-2">
            <MenuButton
              onClick={() => {
                if (window.confirm('Clear the calendar, Plan, tasks and reflections? Settings stay. ⌘Z undoes it.')) {
                  calendar.startFresh()
                  setOpen(false)
                }
              }}
              testId="start-fresh"
            >
              Start fresh…
            </MenuButton>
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

function MenuButton({ onClick, testId, children }: { onClick: () => void; testId: string; children: ReactNode }) {
  return (
    <button type="button" className="w-full rounded-lg px-2 py-1.5 text-left hover:bg-surface" onClick={onClick} data-testid={testId}>
      {children}
    </button>
  )
}

function download(name: string, contents: string, type: string) {
  const url = URL.createObjectURL(new Blob([contents], { type }))
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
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

import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { addDaysISO, formatShortDate, minutesToTimeInput, shortClock, timeInputToMinutes } from '../domain/time'
import { DateField } from './DateField'

const LENGTHS = [5, 10, 15, 20, 30, 45, 60, 90, 120, 180, 240]

interface TimeEditorProps {
  /** The day it is on, or null when it has no time yet. */
  date: string | null
  startMinutes: number | null
  durationMinutes: number
  today: string
  /** The day to suggest when giving something a time for the first time. */
  defaultDate: string
  /** False for a parent, whose length is the total of its steps. */
  lengthEditable?: boolean
  onTime: (date: string, startMinutes: number) => void
  onLength?: (minutes: number) => void
  /** Take it off the calendar. */
  onClear?: () => void
  /** The clock is inside it: shown amber. */
  now?: boolean
  testId?: string
}

function formatLength(minutes: number): string {
  if (minutes < 60) return `${minutes}m`
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  return rest ? `${hours}h ${rest}m` : `${hours}h`
}

/** A chip showing when something is and how long it takes; click it to change either. */
export function TimeEditor({
  date,
  startMinutes,
  durationMinutes,
  today,
  defaultDate,
  lengthEditable = true,
  onTime,
  onLength,
  onClear,
  now = false,
  testId,
}: TimeEditorProps) {
  const [open, setOpen] = useState(false)
  const [at, setAt] = useState({ left: 0, top: 0 })
  const chip = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const [draftDate, setDraftDate] = useState(date ?? defaultDate)
  // Nothing until a time is picked: picking one is what puts it on the calendar.
  const [draftStart, setDraftStart] = useState<number | null>(startMinutes)
  const pending = useRef<number | null>(null)
  const applyRef = useRef<() => void>(() => {})

  /** Changes apply by themselves a moment after the last edit (so typing a time doesn't move it at every digit). */
  function apply(day: string, start: number | null) {
    if (pending.current) window.clearTimeout(pending.current)
    applyRef.current = () => {
      pending.current = null
      applyRef.current = () => {}
      if (start === null) return
      const rounded = Math.round(start / 5) * 5
      if (day === date && rounded === startMinutes) return
      onTime(day, rounded)
    }
    pending.current = window.setTimeout(() => applyRef.current(), 700)
  }
  const flush = () => {
    if (pending.current) window.clearTimeout(pending.current)
    applyRef.current()
  }

  useEffect(() => {
    if (!open) return
    const close = (event: PointerEvent) => {
      const target = event.target as Node
      if (!panel.current?.contains(target) && !chip.current?.contains(target)) {
        flush()
        setOpen(false)
      }
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      flush()
      setOpen(false)
    }
    window.addEventListener('pointerdown', close)
    window.addEventListener('keydown', escape)
    return () => {
      window.removeEventListener('pointerdown', close)
      window.removeEventListener('keydown', escape)
    }
  }, [open])

  function toggle() {
    if (!open && chip.current) {
      const box = chip.current.getBoundingClientRect()
      setAt({ left: Math.min(box.left, window.innerWidth - 272), top: Math.min(box.bottom + 6, window.innerHeight - 230) })
      setDraftDate(date ?? defaultDate)
      setDraftStart(startMinutes)
    }
    if (open) flush()
    setOpen(!open)
  }

  const dayLabel = date ? (date === today ? 'Today' : date === addDaysISO(today, 1) ? 'Tomorrow' : formatShortDate(date)) : null
  const label = dayLabel && startMinutes !== null ? `${dayLabel} ${shortClock(startMinutes)}` : 'No time'

  return (
    <>
      <button
        ref={chip}
        type="button"
        draggable={false}
        onPointerDown={(event) => event.stopPropagation()}
        onClick={(event) => {
          event.stopPropagation()
          toggle()
        }}
        className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 hover:border-accent ${
          now ? 'border-status-doing bg-status-doing text-[#1f1f1f]' : 'border-line bg-surface text-ink'
        } ${date ? '' : 'italic text-muted'}`}
        // Set directly: a global rule makes buttons inherit their font size over size classes.
        style={{ fontSize: 11, lineHeight: '16px' }}
        title="Change the day, time or length"
        aria-label={`${label}, ${formatLength(durationMinutes)}. Change the time`}
        data-testid={testId}
      >
        <span aria-hidden>🕒</span>
        {label} · {formatLength(durationMinutes)}
      </button>
      {open
        ? createPortal(
            <div
              ref={panel}
              className="fixed z-[90] w-64 rounded-2xl border border-line bg-raised p-3 text-sm shadow-2xl"
              style={{ left: at.left, top: at.top }}
              onPointerDown={(event) => event.stopPropagation()}
              data-testid="time-editor"
            >
              <div className="grid grid-cols-2 gap-2">
                <label className="text-xs text-muted">
                  Day
                  <DateField
                    className="mt-1 w-full rounded-lg border border-line bg-surface px-2 py-1 text-sm text-ink"
                    value={draftDate}
                    onChange={(day) => {
                      setDraftDate(day)
                      apply(day, draftStart)
                    }}
                    testId="time-editor-date"
                  />
                </label>
                <label className="text-xs text-muted">
                  Start
                  <input
                    type="time"
                    step={5 * 60}
                    className="mt-1 w-full rounded-lg border border-line bg-surface px-2 py-1 text-sm text-ink"
                    value={draftStart === null ? '' : minutesToTimeInput(draftStart)}
                    onChange={(event) => {
                      const minutes = timeInputToMinutes(event.target.value)
                      if (minutes == null) return
                      setDraftStart(minutes)
                      apply(draftDate, minutes)
                    }}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') {
                        flush()
                        setOpen(false)
                      }
                    }}
                    data-testid="time-editor-start"
                  />
                </label>
              </div>
              <p className="mt-1.5 text-[11px] text-muted" data-testid="time-editor-hint">
                {date ? 'Change the day or time and it moves there.' : 'Pick a time and it goes on the calendar.'}
              </p>

              <div className="mt-3 text-xs text-muted">Length{lengthEditable ? '' : ' (total of its steps)'}</div>
              {lengthEditable && onLength ? (
                <div className="mt-1 flex flex-wrap gap-1">
                  {(LENGTHS.includes(durationMinutes) ? LENGTHS : [...LENGTHS, durationMinutes].sort((a, b) => a - b)).map((minutes) => (
                    <button
                      key={minutes}
                      type="button"
                      className={`rounded-full px-2 py-0.5 text-xs ${
                        minutes === durationMinutes ? 'bg-ink text-surface' : 'border border-line bg-surface text-ink hover:border-accent'
                      }`}
                      onClick={() => onLength(minutes)}
                    >
                      {formatLength(minutes)}
                    </button>
                  ))}
                </div>
              ) : (
                <div className="mt-1 text-sm">{formatLength(durationMinutes)}</div>
              )}

              {date && onClear ? (
                <button
                  type="button"
                  className="mt-3 w-full rounded-full border border-line px-3 py-1 text-xs text-muted hover:text-ink"
                  onClick={() => {
                    onClear()
                    setOpen(false)
                  }}
                >
                  Take it off the calendar
                </button>
              ) : null}
            </div>,
            document.body,
          )
        : null}
    </>
  )
}

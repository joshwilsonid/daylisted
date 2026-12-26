import { useEffect, useRef, useState } from 'react'
import { RepeatCount, RepeatTimes } from './RepeatCount'
import { createPortal } from 'react-dom'
import { MONDAY_FIRST, WEEKDAY_LABELS, type Recurrence } from '../domain/tasks'
import { addDaysISO, formatShortDate, minutesToTimeInput, parseISODate, shortClock, timeInputToMinutes, formatLength } from '../domain/time'
import { DateField } from './DateField'

const LENGTHS = [5, 10, 15, 20, 30, 45, 60, 90, 120, 180, 240]

interface TimeFieldsProps {
  /** The day it is on, or null when it has no time yet. */
  date: string | null
  startMinutes: number | null
  durationMinutes: number
  /** The day to suggest when giving something a time for the first time. */
  defaultDate: string
  /** False for a parent, whose length is the total of its steps. */
  lengthEditable?: boolean
  onTime: (date: string, startMinutes: number) => void
  onLength?: (minutes: number) => void
  /** Take it off the calendar. */
  onClear?: () => void
  /** Its repeat rule, if it repeats. */
  repeat?: Recurrence | null
  /** Make it repeat, or stop (null). Only offered in Plan: Do is about today. */
  onRepeat?: (rule: Recurrence | null) => void
}

interface TimeEditorProps extends TimeFieldsProps {
  today: string
  /** The clock is inside it: shown amber. */
  now?: boolean
  testId?: string
}


const field = 'mt-1 w-full rounded-lg border border-line bg-surface px-2 py-1 text-sm text-ink'

/**
 * Day, start, length and repeat for something on (or going on) the calendar. Used inside the time
 * chip's pop-up, and laid out flat in the details card (no card inside a card).
 */
export function TimeFields({
  date,
  startMinutes,
  durationMinutes,
  defaultDate,
  lengthEditable = true,
  onTime,
  onLength,
  onClear,
  repeat = null,
  onRepeat,
  onEnter,
  wide = false,
}: TimeFieldsProps & {
  /** Enter in the start field: apply now (the pop-up also closes). */
  onEnter?: () => void
  /** Laid out in the details card rather than a narrow pop-up. */
  wide?: boolean
}) {
  const [draftDate, setDraftDate] = useState(date ?? defaultDate)
  // Nothing until a time is picked: picking one is what puts it on the calendar.
  const [draftStart, setDraftStart] = useState<number | null>(startMinutes)
  const pending = useRef<number | null>(null)
  const applyRef = useRef<() => void>(() => {})

  // Moved from elsewhere (dragged, or by the assistant): show where it is now, unless mid-edit.
  useEffect(() => {
    if (pending.current) return
    setDraftDate(date ?? defaultDate)
    setDraftStart(startMinutes)
  }, [date, startMinutes, defaultDate])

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
  // Closing (the pop-up, or the card) applies anything still waiting.
  useEffect(() => () => flush(), []) // eslint-disable-line react-hooks/exhaustive-deps

  const label = (text: string) => <div className={`text-xs text-muted ${wide ? 'mb-1.5' : ''}`}>{text}</div>
  const chip = (on: boolean) =>
    `rounded-full ${wide ? 'px-3 py-1 text-sm' : 'px-2 py-0.5 text-xs'} ${
      on ? 'bg-ink text-surface' : 'border border-line bg-surface text-ink hover:border-accent'
    }`

  return (
    <>
      <div className={`grid grid-cols-2 gap-2 ${wide ? 'max-w-sm' : ''}`}>
        <label className="text-xs text-muted">
          Day
          <DateField
            className={field}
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
            className={field}
            value={draftStart === null ? '' : minutesToTimeInput(draftStart)}
            onChange={(event) => {
              const minutes = timeInputToMinutes(event.target.value)
              if (minutes == null) return
              setDraftStart(minutes)
              apply(draftDate, minutes)
            }}
            onBlur={flush}
            onKeyDown={(event) => {
              if (event.key !== 'Enter') return
              flush()
              onEnter?.()
            }}
            data-testid="time-editor-start"
          />
        </label>
      </div>
      <p className="mt-1.5 text-[11px] text-muted" data-testid="time-editor-hint">
        {date ? 'Change the day or time and it moves there.' : 'Pick a time and it goes on the calendar.'}
      </p>

      <div className="mt-3">
        {label(`Length${lengthEditable ? '' : ' (total of its steps)'}`)}
        {lengthEditable && onLength ? (
          <div className="mt-1 flex flex-wrap gap-1">
            {(LENGTHS.includes(durationMinutes) ? LENGTHS : [...LENGTHS, durationMinutes].sort((a, b) => a - b)).map((minutes) => (
              <button key={minutes} type="button" className={chip(minutes === durationMinutes)} onClick={() => onLength(minutes)}>
                {formatLength(minutes)}
              </button>
            ))}
          </div>
        ) : (
          <div className="mt-1 text-sm">{formatLength(durationMinutes)}</div>
        )}
      </div>

      {onRepeat ? <RepeatChoice date={date ?? defaultDate} repeat={repeat} onRepeat={onRepeat} wide={wide} /> : null}

      {date && onClear ? (
        <button
          type="button"
          className="mt-3 w-full rounded-full border border-line px-3 py-1 text-xs text-muted hover:text-ink"
          onClick={onClear}
        >
          Take it off the calendar
        </button>
      ) : null}
    </>
  )
}

/** A chip showing when something is and how long it takes; click it to change either. */
export function TimeEditor({ today, now = false, testId, ...fields }: TimeEditorProps) {
  const { date, startMinutes, durationMinutes, onRepeat, repeat = null, onClear } = fields
  const [open, setOpen] = useState(false)
  const [at, setAt] = useState({ left: 0, top: 0 })
  const chip = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const close = (event: PointerEvent) => {
      const target = event.target as Node
      if (!panel.current?.contains(target) && !chip.current?.contains(target)) setOpen(false)
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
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
      // Tall enough for the repeat choices when they show.
      const height = onRepeat ? 500 : 230
      setAt({ left: Math.min(box.left, window.innerWidth - 272), top: Math.max(8, Math.min(box.bottom + 6, window.innerHeight - height)) })
    }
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
          now ? 'border-status-doing bg-status-doing text-on-light' : 'border-line bg-surface text-ink'
        } ${date ? '' : 'italic text-muted'}`}
        // Set directly: a global rule makes buttons inherit their font size over size classes.
        style={{ fontSize: 11, lineHeight: '16px' }}
        title="Change the day, time or length"
        aria-label={`${label}, ${formatLength(durationMinutes)}. Change the time`}
        data-testid={testId}
      >
        <span aria-hidden>🕒</span>
        {label} · {formatLength(durationMinutes)}
        {repeat ? (
          <span aria-label="repeats" title="Repeats">
            ↻
          </span>
        ) : null}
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
              <TimeFields
                {...fields}
                onClear={
                  onClear
                    ? () => {
                        onClear()
                        setOpen(false)
                      }
                    : undefined
                }
                onEnter={() => setOpen(false)}
              />
            </div>,
            document.body,
          )
        : null}
    </>
  )
}

type RepeatKind = 'never' | 'daily' | 'weekdays' | 'weekly' | 'monthly'

function kindOf(rule: Recurrence | null): RepeatKind {
  if (!rule) return 'never'
  if (rule.unit === 'day') return 'daily'
  if (rule.unit === 'month') return 'monthly'
  return rule.weekdays.join() === '1,2,3,4,5' ? 'weekdays' : 'weekly'
}

const KINDS: { kind: RepeatKind; label: string }[] = [
  { kind: 'never', label: 'Never' },
  { kind: 'daily', label: 'Daily' },
  { kind: 'weekdays', label: 'Weekdays' },
  { kind: 'weekly', label: 'Weekly' },
  { kind: 'monthly', label: 'Monthly' },
]

/** Repeat: never, daily, weekdays, weekly on chosen days, or monthly on this date; how many times a day and days a week. */
export function RepeatChoice({
  date,
  repeat,
  onRepeat,
  wide = false,
}: {
  date: string
  repeat: Recurrence | null
  onRepeat: (rule: Recurrence | null) => void
  wide?: boolean
}) {
  const kind = kindOf(repeat)
  const weekday = parseISODate(date).getDay()
  const pick = (next: RepeatKind) => {
    if (next === kind) return
    // Other days, the same number of times on each.
    const often = repeat?.perDay ? { perDay: repeat.perDay, times: repeat.times } : {}
    if (next === 'never') onRepeat(null)
    if (next === 'daily') onRepeat({ ...often, every: 1, unit: 'day', weekdays: [] })
    if (next === 'weekdays') onRepeat({ ...often, every: 1, unit: 'week', weekdays: [1, 2, 3, 4, 5] })
    if (next === 'weekly') onRepeat({ ...often, every: 1, unit: 'week', weekdays: [weekday] })
    if (next === 'monthly') onRepeat({ ...often, every: 1, unit: 'month', weekdays: [] })
  }
  return (
    <div className="mt-3" data-testid="time-editor-repeat">
      <div className={`text-xs text-muted ${wide ? 'mb-1.5' : ''}`}>Repeat</div>
      <div className="mt-1 flex flex-wrap gap-1">
        {KINDS.map((option) => (
          <button
            key={option.kind}
            type="button"
            aria-pressed={kind === option.kind}
            className={`rounded-full ${wide ? 'px-3 py-1 text-sm' : 'px-2 py-0.5 text-xs'} ${
              kind === option.kind ? 'bg-ink text-surface' : 'border border-line bg-surface text-ink hover:border-accent'
            }`}
            onClick={() => pick(option.kind)}
            data-testid={`repeat-${option.kind}`}
          >
            {option.label}
          </button>
        ))}
      </div>
      {kind === 'weekly' && repeat ? (
        <div className="mt-1.5 flex gap-1" role="group" aria-label="Repeat on">
          {MONDAY_FIRST.map((day) => {
            const on = repeat.weekdays.includes(day)
            return (
              <button
                key={day}
                type="button"
                aria-pressed={on}
                aria-label={WEEKDAY_LABELS[day]}
                className={`grid ${wide ? 'h-8 w-8' : 'h-7 w-7'} place-items-center rounded-full text-[11px] font-medium ${
                  on ? 'bg-ink text-surface' : 'border border-line bg-surface text-muted hover:border-accent'
                }`}
                onClick={() => {
                  const weekdays = on ? repeat.weekdays.filter((item) => item !== day) : [...repeat.weekdays, day]
                  if (weekdays.length > 0) onRepeat({ ...repeat, weekdays: weekdays.sort((a, b) => a - b) })
                }}
              >
                {WEEKDAY_LABELS[day][0]}
              </button>
            )
          })}
        </div>
      ) : null}
      {repeat ? <RepeatCount rule={repeat} date={date} onChange={onRepeat} /> : null}
      {repeat?.times ? <RepeatTimes times={repeat.times} onChange={(times) => onRepeat({ ...repeat, times })} /> : null}
    </div>
  )
}

import { useState } from 'react'
import { daysPerWeek, MAX_PER_DAY, spreadWeekdays, timesPerDay, type Recurrence } from '../domain/tasks'
import { minutesToTimeInput, parseISODate, timeInputToMinutes } from '../domain/time'

/** How many times a day, and how many days a week, something is done. The days are spread out and can be changed below. */
export function RepeatCount({ rule, date, onChange }: { rule: Recurrence; date: string; onChange: (rule: Recurrence) => void }) {
  const perDay = timesPerDay(rule)
  const days = daysPerWeek(rule)
  return (
    <div className="mt-2 flex flex-wrap gap-x-5 gap-y-2" data-testid="repeat-count">
      <Stepper label="Times a day" value={perDay} max={MAX_PER_DAY} onChange={(count) => onChange({ ...rule, perDay: count, times: undefined })} testId="times-a-day" />
      {days === null ? null : (
        <Stepper
          label="Days a week"
          value={days}
          max={7}
          onChange={(count) =>
            onChange(
              count === 7
                ? { ...rule, unit: 'day', weekdays: [] }
                : { ...rule, unit: 'week', weekdays: spreadWeekdays(count, parseISODate(date).getDay()) },
            )
          }
          testId="days-a-week"
        />
      )}
    </div>
  )
}

function Stepper({ label, value, max, onChange, testId }: { label: string; value: number; max: number; onChange: (value: number) => void; testId: string }) {
  const button = 'grid h-7 w-7 place-items-center rounded-full border border-line bg-surface text-ink hover:border-accent disabled:opacity-40 disabled:hover:border-line'
  return (
    <div className="flex items-center gap-1.5" role="group" aria-label={label} data-testid={testId}>
      <span className="mr-0.5 text-xs text-muted">{label}</span>
      <button type="button" className={button} onClick={() => onChange(value - 1)} disabled={value <= 1} aria-label={`Fewer: ${label.toLowerCase()}`}>
        −
      </button>
      <span className="w-5 text-center text-sm tabular-nums" aria-live="polite">
        {value}
      </span>
      <button type="button" className={button} onClick={() => onChange(value + 1)} disabled={value >= max} aria-label={`More: ${label.toLowerCase()}`}>
        +
      </button>
    </div>
  )
}

/** The start time of each of the day's times. Saved on leaving a field or Enter; one that's taken or empty goes back. */
export function RepeatTimes({ times, onChange }: { times: number[]; onChange: (times: number[]) => void }) {
  return (
    <div className="mt-2 flex flex-wrap items-center gap-1.5" role="group" aria-label="At these times" data-testid="repeat-times">
      <span className="text-xs text-muted">At</span>
      {times.map((time, index) => (
        <TimeInput
          key={`${index}-${time}`}
          value={time}
          label={`Time ${index + 1}`}
          onSave={(next) => {
            if (times.includes(next)) return false
            onChange(times.map((entry, other) => (other === index ? next : entry)).sort((a, b) => a - b))
            return true
          }}
        />
      ))}
    </div>
  )
}

function TimeInput({ value, label, onSave }: { value: number; label: string; onSave: (minutes: number) => boolean }) {
  const [draft, setDraft] = useState(minutesToTimeInput(value))
  const save = () => {
    const minutes = timeInputToMinutes(draft)
    const rounded = minutes == null ? value : Math.round(minutes / 5) * 5
    if (rounded === value || !onSave(rounded)) setDraft(minutesToTimeInput(value))
  }
  return (
    <input
      type="time"
      step={300}
      className="rounded-md border border-line bg-surface px-1.5 py-1 text-xs text-ink"
      value={draft}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={save}
      onKeyDown={(event) => {
        if (event.key === 'Enter') event.currentTarget.blur()
      }}
      aria-label={label}
      data-testid="repeat-time"
    />
  )
}

import { useEffect, useMemo, useRef, useState } from 'react'
import { emojisFor } from '../domain/emoji'
import { suggestRepeats, type RepeatSuggestion } from '../domain/suggest'
import {
  dayProgress,
  describeDue,
  describeRecurrence,
  MONDAY_FIRST,
  WEEKDAY_LABELS,
  weekProgress,
  type DueTone,
  type Recurrence,
  type RecurringTask,
} from '../domain/tasks'
import { formatShortDate, minutesToTimeInput, parseISODate, shortClock, timeInputToMinutes } from '../domain/time'
import { RepeatCount } from './RepeatCount'
import { RepeatingSteps } from './RepeatingSteps'
import type { CalendarController } from '../state/useCalendar'

interface TasksPanelProps {
  calendar: CalendarController
  /** Open the add row straight away (from Create › Repeating task). */
  startAdding?: boolean
}

const DUE_STYLES: Record<DueTone, string> = {
  overdue: 'border-now/50 bg-now/15 text-now',
  today: 'border-task/60 bg-task-soft text-accent',
  soon: 'border-line bg-surface text-ink',
  later: 'border-line bg-surface text-muted',
}

type TaskPatch = { title?: string; notes?: string; recurrence?: Recurrence; startDate?: string; time?: number }

export function TasksPanel({ calendar, startAdding = false }: TasksPanelProps) {
  const { tasks, today } = calendar
  const [adding, setAdding] = useState(startAdding)
  const [openId, setOpenId] = useState<string | null>(null)
  const [justDone, setJustDone] = useState<Set<string>>(new Set())
  const [showCompleted, setShowCompleted] = useState(false)


  const sorted = useMemo(
    () => [...tasks].sort((a, b) => a.nextDue.localeCompare(b.nextDue) || a.title.localeCompare(b.title)),
    [tasks],
  )
  const dueNow = sorted.filter((task) => task.nextDue <= today).length

  const history = useMemo(
    () =>
      tasks
        .flatMap((task) =>
          task.completions.map((completion, index) => ({
            task,
            completion,
            latest: index === task.completions.length - 1,
          })),
        )
        .sort((a, b) => b.completion.date.localeCompare(a.completion.date))
        .slice(0, 30),
    [tasks],
  )

  function tick(task: RecurringTask) {
    setJustDone((current) => new Set(current).add(task.id))
    window.setTimeout(() => {
      calendar.completeTask(task.id)
      setJustDone((current) => {
        const next = new Set(current)
        next.delete(task.id)
        return next
      })
    }, 450)
  }

  return (
    <main className="timeline-scroll min-h-0 flex-1 overflow-auto px-4 py-6">
      <div className="mx-auto max-w-2xl rounded-2xl border border-line bg-paper" data-testid="tasks-panel">
        <div className="flex items-end justify-between border-b border-line px-5 pt-5 pb-3">
          <div>
            <h1 className="text-lg font-semibold tracking-tight">Repeating tasks</h1>
            <p className="text-xs text-muted">
              {tasks.length === 0
                ? 'Habits and chores that come back on a schedule.'
                : `${tasks.length} task${tasks.length === 1 ? '' : 's'} · ${dueNow} due now`}
            </p>
          </div>
        </div>

        {adding ? (
          <NewTaskRow
            today={today}
            suggest={(text) => suggestRepeats(calendar.plan, calendar.data.blocks, text, today, calendar.currentMinutes)}
            onRepeat={(id, input) => {
              calendar.repeatExisting(id, input.recurrence, input.startDate, input.time)
              setAdding(false)
            }}
            onCancel={() => setAdding(false)}
            onCreate={(input) => {
              calendar.addTask(input)
              setAdding(false)
            }}
          />
        ) : (
          <button
            type="button"
            className="flex w-full items-center gap-3 px-5 py-3 text-left text-sm font-medium text-accent hover:bg-raised"
            onClick={() => {
              setOpenId(null)
              setAdding(true)
            }}
            data-testid="add-task"
          >
            <span className="grid h-5 w-5 place-items-center rounded-full border-2 border-accent text-[13px] leading-none">+</span>
            Add a task
          </button>
        )}

        {sorted.length === 0 && !adding ? (
          <div className="px-5 pt-6 pb-10 text-center">
            <div className="mx-auto mb-3 grid h-12 w-12 place-items-center rounded-full bg-actual-soft text-xl text-actual">↻</div>
            <p className="text-sm font-medium">No repeating tasks yet</p>
            <p className="mt-1 text-xs text-muted">Add things like “Stretch, daily” or “Bins, every Thursday”.</p>
          </div>
        ) : null}

        <ul>
          {sorted.map((task) =>
            openId === task.id ? (
              <TaskDetails
                key={task.id}
                task={task}
                today={today}
                onChange={(patch) => calendar.editTask(task.id, patch)}
                onDelete={() => {
                  calendar.deleteTask(task.id)
                  setOpenId(null)
                }}
                onClose={() => setOpenId(null)}
              />
            ) : (
              <TaskRow
                key={task.id}
                task={task}
                today={today}
                checking={justDone.has(task.id)}
                onTick={() => tick(task)}
                onOpen={() => {
                  setAdding(false)
                  setOpenId(task.id)
                }}
              />
            ),
          )}
        </ul>

        {history.length > 0 ? (
          <div className="border-t border-line">
            <button
              type="button"
              className="flex w-full items-center gap-2 px-5 py-3 text-left text-sm font-medium text-muted hover:bg-raised"
              onClick={() => setShowCompleted((value) => !value)}
              aria-expanded={showCompleted}
            >
              <span className={`inline-block transition-transform ${showCompleted ? 'rotate-90' : ''}`}>›</span>
              Completed ({history.length})
            </button>
            {showCompleted ? (
              <ul className="pb-2">
                {history.map(({ task, completion, latest }) => (
                  <li key={`${task.id}-${completion.date}-${completion.due}`} className="group flex items-center gap-3 px-5 py-2">
                    <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-accent text-[11px] text-accent-ink">✓</span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm text-muted line-through">{task.title}</div>
                      <div className="text-[11px] text-muted">Completed {formatShortDate(completion.date)}</div>
                    </div>
                    {latest ? (
                      <button
                        type="button"
                        className="rounded-full px-2 py-1 text-xs text-accent opacity-0 group-hover:opacity-100 hover:bg-raised focus:opacity-100"
                        onClick={() => calendar.undoTask(task.id)}
                      >
                        Undo
                      </button>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : null}
      </div>
      <RepeatingSteps calendar={calendar} />
    </main>
  )
}

function TaskRow({
  task,
  today,
  checking,
  onTick,
  onOpen,
}: {
  task: RecurringTask
  today: string
  checking: boolean
  onTick: () => void
  onOpen: () => void
}) {
  const due = describeDue(task.nextDue, today)
  const day = dayProgress(task, today)
  const week = weekProgress(task, today)

  return (
    <li
      className="group flex cursor-pointer items-start gap-3 px-5 py-2.5 hover:bg-raised"
      onClick={onOpen}
      data-testid={`task-${task.title}`}
    >
      <button
        type="button"
        aria-label={`Mark “${task.title}” done`}
        className={`mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full border-2 text-[11px] transition-colors ${
          checking ? 'border-accent bg-accent text-accent-ink' : 'border-muted/60 text-transparent hover:border-accent hover:text-accent'
        }`}
        onClick={(event) => {
          event.stopPropagation()
          if (!checking) onTick()
        }}
      >
        ✓
      </button>
      <div className="min-w-0 flex-1">
        <div className={`truncate text-sm ${checking ? 'text-muted line-through' : ''}`}>{task.title}</div>
        {task.notes ? <div className="truncate text-xs text-muted">{task.notes}</div> : null}
        <div className="mt-1 flex flex-wrap items-center gap-1.5">
          <span className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${DUE_STYLES[due.tone]}`}>
            {due.label}
            {task.time != null ? `, ${shortClock(task.time)}` : ''}
          </span>
          <span className="flex items-center gap-1 rounded-full border border-line px-2 py-0.5 text-[11px] text-muted">
            <span aria-hidden>↻</span>
            {describeRecurrence(task.recurrence, task.startDate)}
          </span>
          <span className="text-[11px] text-muted tabular-nums" data-testid="task-progress">
            {[day.of > 1 && day.due <= today ? `${day.done}/${day.of} today` : '', week.of > 1 || week.done ? `${week.done}/${Math.max(week.of, week.done)} this week` : ''].filter(Boolean).join(' · ')}
          </span>
        </div>
      </div>
    </li>
  )
}

function NewTaskRow({
  today,
  suggest,
  onRepeat,
  onCreate,
  onCancel,
}: {
  today: string
  /** Activities there already that match what's typed. */
  suggest: (text: string) => RepeatSuggestion[]
  /** An activity was picked: it repeats itself, rather than a second copy of it. */
  onRepeat: (id: string, input: { recurrence: Recurrence; startDate: string; time?: number }) => void
  onCreate: (input: { title: string; notes?: string; recurrence: Recurrence; startDate: string; time?: number }) => void
  onCancel: () => void
}) {
  const [title, setTitle] = useState('')
  const [recurrence, setRecurrence] = useState<Recurrence>({ every: 1, unit: 'day', weekdays: [] })
  const [startDate, setStartDate] = useState(today)
  const [time, setTime] = useState<number | undefined>(undefined)
  const [picked, setPicked] = useState<RepeatSuggestion | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const options = picked ? [] : suggest(title)

  function pick(option: RepeatSuggestion) {
    setPicked(option)
    setTitle(option.title)
    // It keeps the day and time it has, unless they're changed here.
    setStartDate(option.next?.date ?? today)
    setTime(option.next?.startMinutes)
    inputRef.current?.focus()
  }

  useEffect(() => inputRef.current?.focus(), [])

  function submit() {
    if (!title.trim()) return onCancel()
    if (picked) return onRepeat(picked.id, { recurrence, startDate, time })
    onCreate({ title, recurrence, startDate, time })
  }

  return (
    <div className="border-y border-line bg-raised/50 px-5 py-3" data-testid="new-task">
      <div className="flex items-center gap-3">
        <span className="h-5 w-5 shrink-0 rounded-full border-2 border-muted/40" />
        <input
          ref={inputRef}
          className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted"
          placeholder="Title"
          value={title}
          onChange={(event) => {
            setTitle(event.target.value)
            // Another name means something else, without the picked one's day and time.
            if (picked) {
              setPicked(null)
              setStartDate(today)
              setTime(undefined)
            }
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') submit()
            if (event.key === 'Escape') onCancel()
          }}
          data-testid="new-task-title"
        />
      </div>
      <div className="mt-3 pl-8">
        {options.length ? (
          <div className="mb-3" role="group" aria-label="Your activities" data-testid="repeat-suggestions">
            <div className="mb-1.5 text-xs text-muted">Your activities</div>
            <div className="flex flex-wrap gap-1.5">
              {options.map((option) => (
                <button
                  key={option.id}
                  type="button"
                  className="flex max-w-full items-baseline gap-1.5 rounded-full border border-line bg-surface px-3 py-1 text-xs hover:border-accent"
                  onClick={() => pick(option)}
                  title={option.path || undefined}
                  data-testid={`repeat-suggest-${option.title}`}
                >
                  <span className="truncate">
                    {emojisFor(option.title, option.emoji)} {option.title}
                  </span>
                  {option.next ? (
                    <span className="shrink-0 text-muted">
                      {option.next.date === today ? '' : `${formatShortDate(option.next.date)}, `}
                      {shortClock(option.next.startMinutes)}
                    </span>
                  ) : null}
                </button>
              ))}
            </div>
          </div>
        ) : null}
        <RecurrencePicker
          noTimeHint={picked ? (picked.next ? 'Keeps the time it has.' : 'Optional. Goes in your first free time.') : undefined}
          recurrence={recurrence}
          startDate={startDate}
          time={time}
          onChange={setRecurrence}
          onStartChange={setStartDate}
          onTimeChange={setTime}
        />
        <div className="mt-3 flex justify-end gap-2">
          <button type="button" className="rounded-full px-3 py-1.5 text-sm text-muted hover:bg-raised" onClick={onCancel}>
            Cancel
          </button>
          <button
            type="button"
            className="rounded-full bg-accent px-4 py-1.5 text-sm font-medium text-accent-ink disabled:opacity-40"
            onClick={submit}
            disabled={!title.trim()}
            data-testid="new-task-save"
          >
            Add
          </button>
        </div>
      </div>
    </div>
  )
}

function TaskDetails({
  task,
  today,
  onChange,
  onDelete,
  onClose,
}: {
  task: RecurringTask
  today: string
  onChange: (patch: TaskPatch) => void
  onDelete: () => void
  onClose: () => void
}) {
  const [title, setTitle] = useState(task.title)
  const [notes, setNotes] = useState(task.notes ?? '')
  const due = describeDue(task.nextDue, today)

  function commitText() {
    const patch: { title?: string; notes?: string } = {}
    if (title.trim() && title !== task.title) patch.title = title
    if (notes !== (task.notes ?? '')) patch.notes = notes.trim() || undefined
    if (Object.keys(patch).length > 0) onChange(patch)
  }

  return (
    <li className="border-y border-line bg-raised/50 px-5 py-3" data-testid="task-details">
      <div className="flex items-center gap-3">
        <span className="h-5 w-5 shrink-0 rounded-full border-2 border-muted/40" />
        <input
          className="min-w-0 flex-1 bg-transparent text-sm font-medium outline-none"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          onBlur={commitText}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              commitText()
              onClose()
            }
            if (event.key === 'Escape') onClose()
          }}
          autoFocus
        />
      </div>
      <div className="mt-2 space-y-3 pl-8">
        <textarea
          className="w-full resize-none rounded-lg border border-line bg-surface px-3 py-2 text-sm outline-none placeholder:text-muted focus:border-accent"
          rows={2}
          placeholder="Details"
          value={notes}
          onChange={(event) => setNotes(event.target.value)}
          onBlur={commitText}
        />
        <RecurrencePicker
          recurrence={task.recurrence}
          startDate={task.startDate}
          time={task.time}
          onChange={(recurrence) => onChange({ recurrence })}
          onStartChange={(startDate) => onChange({ startDate })}
          onTimeChange={(time) => onChange({ time })}
        />
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
          <span>
            Next due <strong className="font-medium text-ink">{due.label}</strong>
          </span>
          <span>·</span>
          <span>
            Done {task.completions.length} time{task.completions.length === 1 ? '' : 's'}
          </span>
        </div>
        <div className="flex items-center justify-between">
          <button type="button" className="rounded-full px-3 py-1.5 text-sm text-now hover:bg-raised" onClick={onDelete}>
            Delete
          </button>
          <button
            type="button"
            className="rounded-full bg-accent px-4 py-1.5 text-sm font-medium text-accent-ink"
            onClick={() => {
              commitText()
              onClose()
            }}
          >
            Done
          </button>
        </div>
      </div>
    </li>
  )
}

const PRESETS: { label: string; rule: (startDate: string) => Recurrence }[] = [
  { label: 'Daily', rule: () => ({ every: 1, unit: 'day', weekdays: [] }) },
  { label: 'Weekdays', rule: () => ({ every: 1, unit: 'week', weekdays: [1, 2, 3, 4, 5] }) },
  { label: 'Weekly', rule: (start) => ({ every: 1, unit: 'week', weekdays: [parseISODate(start).getDay()] }) },
  { label: 'Monthly', rule: () => ({ every: 1, unit: 'month', weekdays: [] }) },
]

function sameRule(a: Recurrence, b: Recurrence): boolean {
  return a.every === b.every && a.unit === b.unit && a.weekdays.join() === b.weekdays.join()
}

function RecurrencePicker({
  recurrence,
  startDate,
  time,
  noTimeHint = 'Optional. Timed tasks show at that time on the calendar.',
  onChange,
  onStartChange,
  onTimeChange,
}: {
  recurrence: Recurrence
  startDate: string
  time?: number
  noTimeHint?: string
  onChange: (recurrence: Recurrence) => void
  onStartChange: (startDate: string) => void
  onTimeChange: (time: number | undefined) => void
}) {
  const unitLabel = (unit: Recurrence['unit']) => `${unit}${recurrence.every === 1 ? '' : 's'}`

  return (
    <div className="space-y-2.5 text-sm" data-testid="recurrence-picker">
      <div className="flex flex-wrap gap-1.5">
        {PRESETS.map((preset) => {
          const rule = preset.rule(startDate)
          const active = sameRule(rule, recurrence)
          const often = { perDay: recurrence.perDay, times: recurrence.times }
          return (
            <button
              key={preset.label}
              type="button"
              className={`rounded-full border px-3 py-1 text-xs ${
                active ? 'border-accent bg-accent text-accent-ink' : 'border-line bg-surface hover:border-accent'
              }`}
              onClick={() => onChange({ ...rule, ...often })}
            >
              {preset.label}
            </button>
          )
        })}
      </div>

      <RepeatCount rule={recurrence} date={startDate} onChange={onChange} />

      <div className="flex flex-wrap items-center gap-2">
        <span className="text-muted">Every</span>
        <input
          type="number"
          min={1}
          max={365}
          className="w-16 rounded-md border border-line bg-surface px-2 py-1 text-sm"
          value={recurrence.every}
          onChange={(event) => onChange({ ...recurrence, every: Math.max(1, Number(event.target.value) || 1) })}
          aria-label="Repeat interval"
        />
        <select
          className="rounded-md border border-line bg-surface px-2 py-1 text-sm"
          value={recurrence.unit}
          onChange={(event) => {
            const unit = event.target.value as Recurrence['unit']
            onChange({
              ...recurrence,
              unit,
              weekdays: unit === 'week' ? (recurrence.weekdays.length ? recurrence.weekdays : [parseISODate(startDate).getDay()]) : [],
            })
          }}
          aria-label="Repeat unit"
        >
          <option value="day">{unitLabel('day')}</option>
          <option value="week">{unitLabel('week')}</option>
          <option value="month">{unitLabel('month')}</option>
        </select>
        <span className="ml-2 text-muted">starting</span>
        <input
          type="date"
          className="rounded-md border border-line bg-surface px-2 py-1 text-sm"
          value={startDate}
          onChange={(event) => event.target.value && onStartChange(event.target.value)}
          aria-label="Start date"
        />
      </div>

      {recurrence.unit === 'week' ? (
        <div className="flex gap-1.5" role="group" aria-label="Repeat on">
          {MONDAY_FIRST.map((day) => {
            const label = WEEKDAY_LABELS[day]
            const on = recurrence.weekdays.includes(day)
            return (
              <button
                key={label}
                type="button"
                aria-pressed={on}
                aria-label={label}
                className={`grid h-8 w-8 place-items-center rounded-full text-xs font-medium ${
                  on ? 'bg-accent text-accent-ink' : 'border border-line bg-surface text-muted hover:border-accent'
                }`}
                onClick={() => {
                  const weekdays = on ? recurrence.weekdays.filter((item) => item !== day) : [...recurrence.weekdays, day]
                  if (weekdays.length > 0) onChange({ ...recurrence, weekdays: weekdays.sort((a, b) => a - b) })
                }}
              >
                {label[0]}
              </button>
            )
          })}
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        <span className="text-muted">At</span>
        <input
          type="time"
          className="rounded-md border border-line bg-surface px-2 py-1 text-sm"
          value={time == null ? '' : minutesToTimeInput(time)}
          onChange={(event) => onTimeChange(event.target.value ? (timeInputToMinutes(event.target.value) ?? undefined) : undefined)}
          aria-label="Time of day"
          data-testid="task-time"
        />
        {time != null ? (
          <button type="button" className="text-xs text-accent" onClick={() => onTimeChange(undefined)}>
            Any time
          </button>
        ) : (
          <span className="text-xs text-muted">{noTimeHint}</span>
        )}
      </div>

      <p className="text-xs text-muted">
        {describeRecurrence(recurrence, startDate)}
        {time != null ? ` at ${shortClock(time)}` : ''}
      </p>
    </div>
  )
}

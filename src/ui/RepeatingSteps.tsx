import { useState } from 'react'
import { emojisFor } from '../domain/emoji'
import { pathOf } from '../domain/scheduling'
import { historyByItem, minutesSpent } from '../domain/history'
import { repeatProgress } from '../domain/repeat'
import { describeRecurrence } from '../domain/tasks'
import { addDaysISO, formatLength, formatShortDate, minutesToTimeInput, shortClock, timeInputToMinutes } from '../domain/time'
import type { PlanItem, TimeBlock } from '../domain/types'
import { goalColor } from '../domain/universal'
import type { CalendarController } from '../state/useCalendar'
import { RepeatChoice } from './TimeEditor'

const LENGTHS = [5, 10, 15, 20, 30, 45, 60, 90, 120]

/** Steps and activities that repeat with their own time on the calendar: change them all from here. */
export function RepeatingSteps({ calendar }: { calendar: CalendarController }) {
  const { plan, today, currentMinutes } = calendar
  // Sent here from an activity's card: that one is open.
  const [openId, setOpenId] = useState<string | null>(() => plan.find((item) => item.repeat && calendar.planPicked.has(item.id))?.id ?? null)
  const nextOf = (item: PlanItem): TimeBlock | undefined =>
    calendar.data.blocks
      .filter(
        (block) =>
          block.planItemId === item.id &&
          (block.status === 'open' || block.status === 'in_progress') &&
          (block.date > today || (block.date === today && block.startMinutes + block.durationMinutes > currentMinutes)),
      )
      .sort((a, b) => a.date.localeCompare(b.date) || a.startMinutes - b.startMinutes)[0]
  const items = plan
    .filter((item) => item.repeat)
    .map((item) => ({ item, next: nextOf(item) }))
    .sort((a, b) => (a.next?.date ?? '9').localeCompare(b.next?.date ?? '9') || (a.next?.startMinutes ?? 0) - (b.next?.startMinutes ?? 0))
  const history = historyByItem(calendar.data.blocks, plan)
  const dayName = (date: string) => (date === today ? 'Today' : date === addDaysISO(today, 1) ? 'Tomorrow' : formatShortDate(date))

  return (
    <section className="mx-auto mt-4 max-w-2xl rounded-2xl border border-line bg-paper" data-testid="repeating-steps">
      <div className="px-5 pt-5 pb-3">
        <h2 className="text-lg font-semibold tracking-tight">Repeating on the calendar</h2>
        <p className="text-xs text-muted">
          {items.length ? 'Changes here apply to the next one and all after it.' : 'Give a step a repeat in Goals (its 🕒 time) and it shows here.'}
        </p>
      </div>
      <ul>
        {items.map(({ item, next }) => {
          const rule = item.repeat!
          const path = pathOf(plan, item.id).join(' › ')
          const open = openId === item.id
          const spent = minutesSpent(history.get(item.id) ?? [])
          const { day, week } = repeatProgress(calendar.data.blocks, item, today)
          return (
            <li key={item.id} className="border-t border-line" data-testid={`repeating-${item.title}`}>
              <button
                type="button"
                className="flex w-full items-center gap-3 px-5 py-2.5 text-left hover:bg-raised"
                aria-expanded={open}
                onClick={() => setOpenId(open ? null : item.id)}
              >
                <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: goalColor(plan, item.id) ?? '#7986cb' }} aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm">
                    {emojisFor(item.title, item.emoji)} {item.title}
                  </span>
                  <span className="block truncate text-xs text-muted">
                    ↻ {describeRecurrence(rule.rule, rule.startDate)}
                    {next ? ` · ${(rule.rule.times ?? [next.startMinutes]).map(shortClock).join(', ')} · ${formatLength(next.durationMinutes)}` : ''}
                    {path ? ` · ${path}` : ''}
                  </span>
                  {week.of || spent ? (
                    <span className="block truncate text-xs text-muted tabular-nums" data-testid="repeat-progress">
                      {[day.of ? `Today ${day.done}/${day.of}` : '', week.of ? `This week ${week.done}/${week.of}` : '', spent ? `${formatLength(spent)} spent` : ''].filter(Boolean).join(' · ')}
                    </span>
                  ) : null}
                </span>
                {next ? <span className="shrink-0 text-xs text-muted">Next: {dayName(next.date)}</span> : null}
              </button>
              {open ? (
                <div className="bg-raised/50 px-5 pt-1 pb-4 text-sm" data-testid="repeating-edit">
                  {next ? (
                    <div className="flex flex-wrap items-end gap-3">
                      {/* Several times a day have their own times below. */}
                      {rule.rule.times ? null : <label className="text-xs text-muted">
                        Start
                        <StartTime key={next.startMinutes} value={next.startMinutes} onSave={(startMinutes) => calendar.changePlanRepeats(item.id, { startMinutes })} />
                      </label>}
                      <label className="text-xs text-muted">
                        Length
                        <select
                          className="mt-1 block rounded-lg border border-line bg-surface px-2 py-1.5 text-sm text-ink"
                          value={next.durationMinutes}
                          onChange={(event) => calendar.changePlanRepeats(item.id, { durationMinutes: Number(event.target.value) })}
                          data-testid="repeating-length"
                        >
                          {[...new Set([...LENGTHS, next.durationMinutes])]
                            .sort((a, b) => a - b)
                            .map((minutes) => (
                              <option key={minutes} value={minutes}>
                                {formatLength(minutes)}
                              </option>
                            ))}
                        </select>
                      </label>
                    </div>
                  ) : null}
                  <RepeatChoice date={next?.date ?? today} repeat={rule.rule} onRepeat={(to) => calendar.setPlanRepeat(item.id, to, next?.date ?? today, true)} wide />
                </div>
              ) : null}
            </li>
          )
        })}
      </ul>
    </section>
  )
}

/** Saved on Enter or on leaving the field, so typing a time doesn't move things at every digit. */
function StartTime({ value, onSave }: { value: number; onSave: (minutes: number) => void }) {
  const [draft, setDraft] = useState(minutesToTimeInput(value))
  const save = () => {
    const minutes = timeInputToMinutes(draft)
    if (minutes == null) return setDraft(minutesToTimeInput(value))
    const rounded = Math.round(minutes / 5) * 5
    if (rounded !== value) onSave(rounded)
  }
  return (
    <input
      type="time"
      step={300}
      className="mt-1 block rounded-lg border border-line bg-surface px-2 py-1 text-sm text-ink"
      value={draft}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={save}
      onKeyDown={(event) => {
        if (event.key === 'Enter') save()
      }}
      data-testid="repeating-start"
    />
  )
}

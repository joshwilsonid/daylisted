import { useEffect, useRef, useState, type DragEvent } from 'react'
import { addDaysISO, formatHourLabel, parseISODate, shortRange, snapTo, weekStart, formatLength } from '../domain/time'
import { DAY_MINUTES, MIN_DURATION, type TimeBlock } from '../domain/types'
import { goalColor } from '../domain/universal'
import { isFixed } from '../domain/blocks'
import { activityFill } from './goalFill'
import { PinIcon } from './PinIcon'
import type { CalendarController } from '../state/useCalendar'
import { PLAN_MIME, planDrag } from './planDrag'

const PX_PER_MINUTE = 0.8

/**
 * The week at a glance, Monday to Sunday: every activity in its status colour. Click a day or an
 * activity to open it in the day view; drag something from Unscheduled onto a day to schedule it.
 */
export function WeekView({ calendar, onOpenDay }: { calendar: CalendarController; onOpenDay: (iso: string) => void }) {
  const monday = weekStart(calendar.date)
  const days = Array.from({ length: 7 }, (_, index) => addDaysISO(monday, index))
  const blocks = calendar.data.blocks.filter((block) => block.date >= days[0] && block.date <= days[6] && block.status !== 'skipped')
  // From 6am, or earlier if something starts earlier that week.
  const earliest = Math.min(6 * 60, ...blocks.map((block) => Math.floor(block.startMinutes / 60) * 60))
  const hours = Array.from({ length: (DAY_MINUTES - earliest) / 60 }, (_, index) => earliest / 60 + index)
  const [dropDay, setDropDay] = useState<{ iso: string; start: number } | null>(null)
  // Opens on the morning, or an hour before now in the current week.
  const scrollRef = useRef<HTMLDivElement>(null)
  const thisWeek = days.includes(calendar.today)
  useEffect(() => {
    const from = thisWeek ? Math.min(calendar.currentMinutes - 60, 20 * 60) : 7 * 60
    scrollRef.current?.scrollTo({ top: Math.max(0, (from - earliest) * PX_PER_MINUTE) })
    // Only when the week changes, not every minute.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [monday])
  // The Now button (or T) brings the current time to the middle.
  useEffect(() => {
    const node = scrollRef.current
    if (!node || calendar.todayJump === 0) return
    node.scrollTo({ top: (calendar.currentMinutes - earliest) * PX_PER_MINUTE - node.clientHeight / 2, behavior: 'smooth' })
    // Only when Now is pressed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [calendar.todayJump])

  const minutesAt = (event: DragEvent<HTMLElement>) => {
    const rect = event.currentTarget.getBoundingClientRect()
    const duration = planDrag.current?.durationMinutes ?? 30
    return Math.max(earliest, Math.min(snapTo((event.clientY - rect.top) / PX_PER_MINUTE + earliest, MIN_DURATION), DAY_MINUTES - duration))
  }

  return (
    <section className="flex min-h-0 flex-1 flex-col" data-testid="week-view">
      <div className="grid grid-cols-[3.5rem_repeat(7,minmax(0,1fr))] border-b border-line px-2 pt-3 pb-2">
        <span />
        {days.map((iso) => {
          const date = parseISODate(iso)
          const isToday = iso === calendar.today
          return (
            <button
              key={iso}
              type="button"
              className="flex flex-col items-center rounded-xl py-1 hover:bg-raised"
              onClick={() => onOpenDay(iso)}
              title="Open this day"
              data-testid={`week-day-${iso}`}
            >
              <span className={`text-[11px] font-medium tracking-wide uppercase ${isToday ? 'text-accent' : 'text-muted'}`}>
                {date.toLocaleDateString(undefined, { weekday: 'short' })}
              </span>
              <span className={`grid h-8 w-8 place-items-center rounded-full text-lg ${isToday ? 'bg-accent text-accent-ink' : 'text-ink'}`}>
                {date.getDate()}
              </span>
            </button>
          )
        })}
      </div>
      <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto px-2 pb-4">
        <div className="relative grid grid-cols-[3.5rem_repeat(7,minmax(0,1fr))]" style={{ height: (DAY_MINUTES - earliest) * PX_PER_MINUTE }}>
          <div className="relative">
            {hours.map((hour) => (
              <span
                key={hour}
                className="absolute right-2 -translate-y-1/2 text-[10px] text-muted"
                style={{ top: (hour * 60 - earliest) * PX_PER_MINUTE }}
              >
                {hour === earliest / 60 ? '' : formatHourLabel(hour)}
              </span>
            ))}
          </div>
          {days.map((iso) => (
            <div
              key={iso}
              className={`relative border-l border-line ${dropDay?.iso === iso ? 'bg-accent/10' : ''}`}
              onDragOver={(event) => {
                if (!event.dataTransfer.types.includes(PLAN_MIME)) return
                event.preventDefault()
                event.dataTransfer.dropEffect = 'copy'
                const start = minutesAt(event)
                if (dropDay?.iso !== iso || dropDay.start !== start) setDropDay({ iso, start })
              }}
              onDragLeave={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropDay(null)
              }}
              onDrop={(event) => {
                const planId = event.dataTransfer.getData(PLAN_MIME)
                setDropDay(null)
                if (!planId) return
                event.preventDefault()
                calendar.schedulePlanItem(planId, minutesAt(event), iso)
                planDrag.current = null
              }}
              data-testid={`week-column-${iso}`}
            >
              {hours.map((hour) => (
                <div key={hour} className="absolute inset-x-0 border-t border-line/60" style={{ top: (hour * 60 - earliest) * PX_PER_MINUTE }} />
              ))}
              {blocks
                .filter((block) => block.date === iso)
                .map((block) => (
                  <WeekBlock
                    key={block.id}
                    block={block}
                    top={(block.startMinutes - earliest) * PX_PER_MINUTE}
                    now={iso === calendar.today ? calendar.currentMinutes : null}
                    goal={goalColor(calendar.plan, block.planItemId)}
                    past={iso < calendar.today || (iso === calendar.today && block.startMinutes + block.durationMinutes <= calendar.currentMinutes)}
                    onOpen={() => {
                      onOpenDay(iso)
                      calendar.setSelectedId(block.id)
                    }}
                  />
                ))}
              {dropDay?.iso === iso ? (
                <div
                  className="pointer-events-none absolute inset-x-1 rounded-md border-2 border-dashed border-accent bg-accent/15 px-1 text-[11px] text-ink"
                  style={{ top: (dropDay.start - earliest) * PX_PER_MINUTE, height: Math.max((planDrag.current?.durationMinutes ?? 30) * PX_PER_MINUTE, 14) }}
                >
                  {planDrag.current?.title}
                </div>
              ) : null}
              {iso === calendar.today && calendar.currentMinutes >= earliest ? (
                <div
                  className="pointer-events-none absolute inset-x-0 z-10 h-0.5 bg-now-line shadow-[0_0_0_1px_rgba(0,0,0,0.45)]"
                  style={{ top: (calendar.currentMinutes - earliest) * PX_PER_MINUTE }}
                  aria-hidden
                />
              ) : null}
            </div>
          ))}
        </div>
      </div>
    </section>
  )
}

function WeekBlock({
  block,
  top,
  now,
  onOpen,
  goal,
  past,
}: {
  block: TimeBlock
  top: number
  now: number | null
  onOpen: () => void
  goal?: string
  /** Its time has gone (an earlier day, or earlier today). */
  past: boolean
}) {
  const done = block.status === 'done'
  const running = !done && now !== null && block.startMinutes <= now && now < block.startMinutes + block.durationMinutes
  // Goal colour fill (as in the day view), grey once done; amber outline now.
  const missed = block.track === 'planned' && block.status === 'open' && !running && past
  const cancelled = block.status === 'skipped'
  const tone = cancelled ? 'border-dashed border-line-strong text-muted line-through opacity-70' : running ? 'ring-2 ring-inset ring-status-doing' : ''
  const height = Math.max(block.durationMinutes * PX_PER_MINUTE, 12)
  return (
    <button
      type="button"
      className={`absolute inset-x-0.5 overflow-hidden rounded-md border border-surface px-1 text-left ${tone}`}
      style={{
        top,
        height,
        ...(cancelled ? {} : activityFill(goal, done)),
      }}
      onClick={onOpen}
      title={`${block.title} · ${shortRange(block.startMinutes, block.durationMinutes)}`}
      aria-label={`${block.title}, ${shortRange(block.startMinutes, block.durationMinutes)}, ${done ? 'done' : cancelled ? 'cancelled' : missed ? 'missed' : 'not done'}`}
      data-testid={`week-block-${block.title}`}
    >
      <span className="block truncate text-[11px] leading-[13px] font-medium">
        {isFixed(block) ? <PinIcon className="mr-0.5 inline-block h-2.5 w-2.5" /> : null}
        {block.title}
      </span>
      {height >= 28 ? <span className="block truncate text-[10px] leading-3 opacity-85">
          {shortRange(block.startMinutes, block.durationMinutes)} · {formatLength(block.durationMinutes)}
        </span> : null}
    </button>
  )
}

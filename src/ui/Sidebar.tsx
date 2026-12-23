import { useMemo, useState, type DragEvent, type MouseEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { titleEmojis } from '../domain/emoji'
import { addDaysISO, formatShortDate, parseISODate, shortClock, todayISO } from '../domain/time'
import { childrenOf, leavesOf, levelOf, totalMinutes } from '../domain/plan'
import { DEFAULT_PRIORITY, PRIORITIES } from '../domain/priority'
import { isOnCalendar, planPriority, rootOf, unscheduledChildren } from '../domain/universal'
import { upcomingBlocks } from '../domain/insights'
import type { Activity, PlanItem, TimeBlock } from '../domain/types'
import type { CalendarController } from '../state/useCalendar'
import { ACTIVITY_MIME, activityDrag } from './activityDrag'
import { PLAN_MIME, planDrag } from './planDrag'
import { TimeEditor } from './TimeEditor'
import { TIER_INDENT, tierName, tierRowClass } from './tierStyle'
import { ChevronIcon } from './HeaderBar'

interface SidebarProps {
  calendar: CalendarController
  onPickDate: (iso: string) => void
  /** Pinned below the scrolling sidebar content. */
  footer?: ReactNode
}

const DURATIONS = [5, 10, 15, 30, 45, 60, 90, 120]

const SIDEBAR_KEY = 'daylisted.sidebarWidth'
const SIDEBAR_DEFAULT = 488
const SIDEBAR_MIN = 300

/** As wide as the user dragged it last time, within what fits beside the calendar. */
function fitWidth(width: number): number {
  const max = Math.max(SIDEBAR_MIN, Math.round(window.innerWidth * 0.7))
  return Math.min(max, Math.max(SIDEBAR_MIN, Math.round(width)))
}

export function Sidebar({ calendar, onPickDate, footer }: SidebarProps) {
  const [width, setWidth] = useState(() => fitWidth(Number(localStorage.getItem(SIDEBAR_KEY)) || SIDEBAR_DEFAULT))
  const [resizing, setResizing] = useState(false)

  const saveWidth = (next: number) => {
    const fitted = fitWidth(next)
    setWidth(fitted)
    localStorage.setItem(SIDEBAR_KEY, String(fitted))
  }

  const startResize = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return
    event.preventDefault()
    const startX = event.clientX
    const startWidth = width
    setResizing(true)
    document.body.style.cursor = 'col-resize'
    document.body.style.userSelect = 'none'
    const onMove = (move: PointerEvent) => setWidth(fitWidth(startWidth + move.clientX - startX))
    const onUp = (up: PointerEvent) => {
      saveWidth(startWidth + up.clientX - startX)
      setResizing(false)
      document.body.style.cursor = ''
      document.body.style.userSelect = ''
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }

  return (
    // On a narrow screen it slides over the calendar as a drawer instead of taking its own column.
    <aside
      className="fixed inset-y-0 left-0 z-[85] flex max-w-[88vw] shrink-0 flex-col bg-paper shadow-2xl md:relative md:inset-auto md:z-auto md:max-w-none md:shadow-none"
      style={{ width }}
      data-testid="sidebar"
    >
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize the sidebar"
        aria-valuenow={width}
        aria-valuemin={SIDEBAR_MIN}
        tabIndex={0}
        className="group absolute top-0 -right-1.5 bottom-0 z-20 flex w-3 cursor-col-resize justify-center outline-none"
        onPointerDown={startResize}
        onDoubleClick={() => saveWidth(SIDEBAR_DEFAULT)}
        onKeyDown={(event) => {
          if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
            event.preventDefault()
            saveWidth(width + (event.key === 'ArrowRight' ? 24 : -24))
          }
        }}
        title="Drag to resize · double-click to reset"
        data-testid="sidebar-resize"
      >
        <div
          className={`h-full w-0.5 rounded-full transition-colors ${
            resizing ? 'bg-accent' : 'bg-transparent group-hover:bg-accent/60 group-focus-visible:bg-accent'
          }`}
        />
      </div>
      <div className="timeline-scroll flex min-h-0 flex-1 flex-col overflow-y-auto px-3 pb-4">
        <MiniMonth selected={calendar.date} today={calendar.today} onPick={onPickDate} />

        <TaskLists calendar={calendar} onPickDate={onPickDate} />
      </div>
      {footer ? <div className="shrink-0 px-3 pb-3">{footer}</div> : null}
    </aside>
  )
}

type ListTab = 'unscheduled' | 'scheduled'
type ScheduledRange = 'today' | 'week' | 'month'

const RANGES: { id: ScheduledRange; label: string }[] = [
  { id: 'today', label: 'Today' },
  { id: 'week', label: 'This week' },
  { id: 'month', label: 'This month' },
]

/** Sunday of the week `iso` is in (weeks start on Monday, as in the mini calendar). */
function weekEnd(iso: string): string {
  const day = parseISODate(iso).getDay()
  return addDaysISO(iso, day === 0 ? 0 : 7 - day)
}

/** Days from `iso` to the last day of its month. */
function daysToMonthEnd(iso: string): number {
  const date = parseISODate(iso)
  const last = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate()
  return last - date.getDate()
}

const TABS: { id: ListTab; label: string }[] = [
  { id: 'unscheduled', label: 'Unscheduled' },
  { id: 'scheduled', label: 'Scheduled' },
]

/** The left-hand lists: what has no time yet (by priority), and what is already on the calendar. */
function TaskLists({ calendar, onPickDate }: { calendar: CalendarController; onPickDate: (iso: string) => void }) {
  const [tab, setTab] = useState<ListTab>('unscheduled')
  const [dropOn, setDropOn] = useState<ListTab | null>(null)

  /** Unscheduled takes Plan items. */
  const dropHandlers = (list: ListTab) => ({
    onDragOver: (event: DragEvent<HTMLElement>) => {
      if (list !== 'unscheduled' || !event.dataTransfer.types.includes(PLAN_MIME)) return
      event.preventDefault()
      event.dataTransfer.dropEffect = 'copy'
      if (dropOn !== list) setDropOn(list)
    },
    onDragLeave: (event: DragEvent<HTMLElement>) => {
      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropOn(null)
    },
    onDrop: (event: DragEvent<HTMLElement>) => {
      setDropOn(null)
      const planId = event.dataTransfer.getData(PLAN_MIME)
      if (list !== 'unscheduled' || !planId) return
      event.preventDefault()
      calendar.unschedulePlanItem(planId)
      planDrag.current = null
      setTab('unscheduled')
    },
  })
  const [range, setRange] = useState<ScheduledRange>('today')
  // Everything not done from now to the end of this week or month, whichever is later; each range is a slice.
  const sunday = weekEnd(calendar.today)
  const monthEnd = addDaysISO(calendar.today, daysToMonthEnd(calendar.today))
  const ahead = upcomingBlocks(calendar.data.blocks, calendar.today, calendar.currentMinutes, 31)
  const ranges: Record<ScheduledRange, TimeBlock[]> = {
    today: ahead.filter((block) => block.date === calendar.today),
    week: ahead.filter((block) => block.date <= sunday),
    month: ahead.filter((block) => block.date <= monthEnd),
  }
  const inRange = ranges[range]
  const counts: Record<ListTab, number> = {
    unscheduled: calendar.missed.length + calendar.unscheduled.length,
    scheduled: inRange.length,
  }
  // Scheduled: highest priority (of the level 1 activity each belongs to) first, then soonest.
  const scheduledByPriority = inRange
    .map((block, index) => {
      const root = block.planItemId ? rootOf(calendar.plan, block.planItemId) : undefined
      return {
        block,
        index,
        priority: root ? planPriority(root) : DEFAULT_PRIORITY,
      }
    })
    .sort((a, b) => a.priority - b.priority || a.index - b.index)
  const when = (date: string, start: number) =>
    `${date === calendar.today ? 'Today' : date === addDaysISO(calendar.today, 1) ? 'Tomorrow' : formatShortDate(date)}, ${shortClock(start)}`

  return (
    <section className="mt-5 flex-1" data-testid="task-lists">
      <div className="flex rounded-full border border-line p-0.5" role="tablist" aria-label="Lists">
        {TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            className={`flex flex-1 items-center justify-center gap-1.5 rounded-full px-2 py-1.5 text-sm ${
              tab === item.id ? 'bg-accent font-medium text-accent-ink' : 'text-ink hover:bg-raised'
            } ${dropOn === item.id ? 'ring-2 ring-accent ring-offset-2 ring-offset-paper' : ''}`}
            onClick={() => setTab(item.id)}
            {...dropHandlers(item.id)}
            {...(item.id === 'unscheduled' ? { 'data-unscheduled-drop': '' } : {})}
            data-testid={`list-tab-${item.id}`}
          >
            {item.label}
            {counts[item.id] > 0 ? (
              <span className={`text-xs tabular-nums ${tab === item.id ? 'opacity-70' : 'text-muted'}`}>{counts[item.id]}</span>
            ) : null}
          </button>
        ))}
      </div>

      <div
        className={`mt-2 min-h-24 rounded-xl data-[drop-active]:bg-accent/10 data-[drop-active]:outline-2 data-[drop-active]:outline-accent data-[drop-active]:outline-dashed ${dropOn === tab ? 'bg-accent/10' : ''}`}
        {...dropHandlers(tab)}
        {...(tab === 'unscheduled' ? { 'data-unscheduled-drop': '' } : {})}
      >
        {tab === 'unscheduled' ? (
          <>
            {calendar.unscheduled.length > 0 ? (
              <button
                type="button"
                className="mb-2 w-full rounded-full bg-accent px-3 py-1.5 text-sm font-medium text-accent-ink hover:opacity-90"
                onClick={calendar.planMyDay}
                title="Fill the free time on this day with waiting steps, top priority first (P)"
                data-testid="plan-my-day"
              >
                Plan my day
              </button>
            ) : null}
            <ActivityInput calendar={calendar} />
            {counts.unscheduled === 0 ? (
              <Hint>
                Things to do with no time yet. Priority 1 is do first, 10 is whenever. When you finish something early, the top one starts
                next. Anything you miss lands here too.
              </Hint>
            ) : (
              <>
                <ul className="mt-2 space-y-1.5" data-testid="unscheduled-list">
                  {calendar.missed.map((block) => (
                    <ListRow
                      key={block.id}
                      item={{
                        id: block.id,
                        title: block.title,
                        durationMinutes: block.durationMinutes,
                        createdAt: block.createdAt,
                      }}
                      detail={`Missed · ${when(block.date, block.startMinutes).replace(/^Today/, 'today')} · ${formatDuration(block.durationMinutes)}`}
                      stripe="border-status-todo"
                      actions={[]}
                      onDone={() => calendar.setStatus(block.id, 'done')}
                      onRemove={() => calendar.setStatus(block.id, 'skipped')}
                      time={<BlockTime calendar={calendar} block={block} />}
                      onRename={(title) => calendar.patchBlock(block.id, { title })}
                      removeLabel={`Cancel ${block.title}`}
                      testId={`missed-${block.title}`}
                    />
                  ))}
                  {calendar.unscheduled.map((item) => (
                    <PlanListRow key={item.id} calendar={calendar} item={item} level={1} rootPriority={planPriority(item)} />
                  ))}
                </ul>
                <Hint>
                  The Plan’s activities with no time yet, by priority: 1 is do first, 10 is whenever. Drag a row onto the calendar to give
                  it a time, onto another row to share its priority, or drag an activity off the calendar back here.
                </Hint>
              </>
            )}
          </>
        ) : null}

        {tab === 'scheduled' ? (
          <div className="mb-2 flex gap-1" role="tablist" aria-label="Scheduled for">
            {RANGES.map((item) => (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={range === item.id}
                className={`flex flex-1 items-center justify-center gap-1 rounded-full border px-2 py-1 text-xs ${
                  range === item.id ? 'border-accent bg-accent/15 font-medium text-ink' : 'border-line text-muted hover:bg-raised hover:text-ink'
                }`}
                onClick={() => setRange(item.id)}
                data-testid={`range-${item.id}`}
              >
                {item.label}
                <span className="tabular-nums opacity-70">{ranges[item.id].length}</span>
              </button>
            ))}
          </div>
        ) : null}

        {tab === 'scheduled' ? (
          counts.scheduled === 0 ? (
            <Hint>
              Nothing scheduled {range === 'today' ? 'for the rest of today' : range === 'week' ? 'for the rest of this week' : 'for the rest of this month'}.
              Drag something from Unscheduled onto the calendar, or tell the assistant.
            </Hint>
          ) : (
            <>
              <ul className="space-y-1.5" data-testid="scheduled-list">
                {scheduledByPriority.map(({ block, priority }) => {
                  // Amber while the clock is inside it (or it's set to In progress), as on the calendar.
                  const now =
                    block.status === 'in_progress' ||
                    (block.date === calendar.today &&
                      block.startMinutes <= calendar.currentMinutes &&
                      calendar.currentMinutes < block.startMinutes + block.durationMinutes)
                  return (
                    <li
                      key={block.id}
                      className={`flex items-center gap-2 rounded-lg border-l-4 py-2 pr-2 pl-2.5 ${
                        now ? 'border-status-doing bg-status-doing/15' : 'border-status-todo bg-raised hover:bg-raised-hover'
                      }`}
                      data-testid={`scheduled-${block.title}`}
                      data-now={now || undefined}
                    >
                      <div
                        role="button"
                        tabIndex={0}
                        className="min-w-0 flex-1 cursor-pointer text-left"
                        onClick={() => {
                          onPickDate(block.date)
                          calendar.setSelectedId(block.id)
                        }}
                        onKeyDown={(event) => {
                          if (event.key !== 'Enter' || event.target !== event.currentTarget) return
                          onPickDate(block.date)
                          calendar.setSelectedId(block.id)
                        }}
                      >
                        <EditableTitle title={block.title} onSave={(title) => calendar.patchBlock(block.id, { title })} />
                        <div className="flex items-center gap-1.5 truncate text-[11px] text-muted">
                          {now ? <span className="rounded-full bg-status-doing px-1.5 font-semibold text-on-light">Now</span> : null}
                          <span title="Priority of the goal it belongs to">P{priority}</span>
                          <TierBadge level={block.planItemId ? levelOf(calendar.plan, block.planItemId) : 1} />
                          <span className="truncate">{pathOf(calendar.plan, block.planItemId).replace(/^ · /, '') || 'Goal'}</span>
                        </div>
                      </div>
                      <BlockTime calendar={calendar} block={block} now={now} />
                      <button
                        type="button"
                        className="rounded-full px-2 py-1 text-xs text-accent hover:bg-surface"
                        onClick={() => calendar.unscheduleBlock(block.id)}
                        title="Take it off the calendar and put it back in Unscheduled"
                        data-testid={`unschedule-${block.title}`}
                      >
                        Unschedule
                      </button>
                    </li>
                  )
                })}
              </ul>
              <Hint>
                Everything on the calendar that isn’t done yet, {range === 'today' ? 'for the rest of today' : range === 'week' ? 'to Sunday' : 'to the end of the month'}, by
                priority (1 first), then soonest. Click one to open it.
              </Hint>
            </>
          )
        ) : null}
      </div>
    </section>
  )
}

function Hint({ children }: { children: ReactNode }) {
  return <p className="px-2 pt-2 text-xs leading-5 text-muted">{children}</p>
}

interface RowAction {
  label: string
  title: string
  onClick: () => void
  accent?: boolean
}

interface ListRowProps {
  item: Activity
  detail: string
  /** Left edge colour; green for a missed activity. */
  stripe?: string
  actions: RowAction[]
  onRemove: () => void
  removeLabel: string
  testId: string
  /** 1 (do first) to 10 (whenever); missed activities have none. */
  priority?: number
  onPriority?: (priority: number) => void
  /** Another row dropped on this one takes this row's priority. */
  onPrioritise?: (id: string, priority: number) => void
  /** A time chip shown under the title. */
  time?: ReactNode
  /** Rename it from the row. */
  onRename?: (title: string) => void
  /** A tick circle: I did it. */
  onDone?: () => void
}

/** A click on the row itself, not on a button, field or menu inside it, opens or closes its details. */
function onRowClick(toggle: () => void) {
  return (event: MouseEvent<HTMLElement>) => {
    if ((event.target as HTMLElement).closest('button, select, input, textarea, a, [role="button"], [data-no-toggle]')) return
    toggle()
  }
}

/** One draggable row in Unscheduled: drag it onto the calendar to give it a time. */
function ListRow({
  item,
  detail,
  stripe = 'border-line-strong',
  actions,
  onRemove,
  removeLabel,
  testId,
  priority,
  onPriority,
  onPrioritise,
  time,
  onRename,
  onDone,
}: ListRowProps) {
  const [over, setOver] = useState(false)
  // Just the title until clicked; a click shows when, how long, priority and actions.
  const [details, setDetails] = useState(false)
  return (
    <li
      draggable
      onClick={onRowClick(() => setDetails(!details))}
      aria-expanded={details}
      onDragStart={(event) => {
        activityDrag.current = item
        event.dataTransfer.setData(ACTIVITY_MIME, item.id)
        event.dataTransfer.setData('text/plain', item.title)
        event.dataTransfer.effectAllowed = 'copyMove'
      }}
      onDragEnd={() => {
        activityDrag.current = null
      }}
      onDragOver={(event) => {
        if (priority === undefined || !onPriority || !event.dataTransfer.types.includes(ACTIVITY_MIME)) return
        if (activityDrag.current?.id === item.id) return
        event.preventDefault()
        event.stopPropagation()
        event.dataTransfer.dropEffect = 'move'
        setOver(true)
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(event) => {
        setOver(false)
        const id = event.dataTransfer.getData(ACTIVITY_MIME)
        if (priority === undefined || !onPrioritise || !id || id === item.id) return
        event.preventDefault()
        event.stopPropagation()
        // Dropping one row on another gives it that row's priority.
        onPrioritise(id, priority)
      }}
      className={`group flex cursor-pointer items-center gap-1 rounded-lg border-l-4 bg-raised py-2 pr-1.5 pl-2.5 active:cursor-grabbing ${stripe} ${
        over ? 'ring-2 ring-accent' : ''
      }`}
      data-priority={priority}
      data-testid={testId}
    >
      <span className="mr-1 text-muted" aria-hidden>
        ⋮⋮
      </span>
      {details && priority !== undefined && onPriority ? (
        <select
          className={`mr-1 shrink-0 appearance-none rounded-full px-2 py-0.5 text-center text-xs font-semibold tabular-nums ${
            priority === 1 ? 'bg-accent text-accent-ink' : priority <= 3 ? 'bg-surface text-ink' : 'border border-line text-muted'
          }`}
          value={priority}
          onChange={(event) => onPriority(Number(event.target.value))}
          aria-label={`Priority of ${item.title}`}
          title="Priority: 1 is do first, 10 is whenever"
          data-testid={`priority-${item.title}`}
        >
          {PRIORITIES.map((value) => (
            <option key={value} value={value}>
              {value}
            </option>
          ))}
        </select>
      ) : null}
      {onDone ? (
        <button
          type="button"
          className="mr-1 grid h-5 w-5 shrink-0 place-items-center rounded-full border-2 border-status-todo text-[11px] text-transparent hover:bg-status-todo hover:text-on-light"
          onClick={onDone}
          aria-label={`Mark ${item.title} done`}
          title="I did it: mark it done where it was"
          data-testid={`done-${item.title}`}
        >
          ✓
        </button>
      ) : null}
      <div className="min-w-0 flex-1">
        {onRename ? (
          <EditableTitle title={item.title} onSave={onRename} editable={details} />
        ) : (
          <div className="truncate text-sm">
            <span className="mr-1" aria-hidden="true">
              {titleEmojis(item.title)}
            </span>
            {item.title}
          </div>
        )}
        {details ? (
          <>
            <div className="truncate text-[11px] text-muted">{detail}</div>
            {time ? <div className="mt-0.5">{time}</div> : null}
          </>
        ) : null}
      </div>
      {(details ? actions : []).map((action) => (
        <button
          key={action.label}
          type="button"
          className={`rounded-full px-2 py-1 text-xs hover:bg-surface ${action.accent ? 'text-accent' : 'text-muted hover:text-ink'}`}
          onClick={action.onClick}
          title={action.title}
        >
          {action.label}
        </button>
      ))}
      <button
        type="button"
        className="grid h-6 w-6 place-items-center rounded-full text-muted opacity-0 group-hover:opacity-100 hover:bg-surface focus:opacity-100"
        onClick={onRemove}
        aria-label={removeLabel}
        title={removeLabel.startsWith('Cancel') ? 'Cancel it' : 'Remove'}
      >
        ×
      </button>
    </li>
  )
}

function formatDuration(minutes: number): string {
  if (minutes < 60) return `${minutes} min`
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  return rest ? `${hours} hr ${rest} min` : `${hours} hr`
}

function ActivityInput({ calendar }: { calendar: CalendarController }) {
  const [title, setTitle] = useState('')
  const [duration, setDuration] = useState(5)
  const [priority, setPriority] = useState(DEFAULT_PRIORITY)

  function submit() {
    if (!title.trim()) return
    calendar.addPlanItem(title, null, duration, priority)
    setTitle('')
  }

  return (
    <form
      className="flex items-center gap-1.5 rounded-lg border border-line bg-surface px-2 py-1.5 focus-within:border-accent"
      onSubmit={(event) => {
        event.preventDefault()
        submit()
      }}
    >
      <span className="text-lg leading-none text-muted">+</span>
      <input
        className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted"
        placeholder="Add something to do"
        aria-label="Add something to do"
        value={title}
        onChange={(event) => setTitle(event.target.value)}
        data-testid="activity-title"
      />
      <select
        className="rounded bg-raised px-1 py-0.5 text-xs text-muted"
        value={duration}
        onChange={(event) => setDuration(Number(event.target.value))}
        aria-label="Length"
        data-testid="activity-duration"
      >
        {DURATIONS.map((option) => (
          <option key={option} value={option}>
            {formatDuration(option)}
          </option>
        ))}
      </select>
      <select
        className="rounded bg-raised px-1 py-0.5 text-xs text-muted"
        value={priority}
        onChange={(event) => setPriority(Number(event.target.value))}
        aria-label="Priority: 1 is do first, 10 is whenever"
        title="Priority: 1 is do first, 10 is whenever"
        data-testid="activity-priority"
      >
        {PRIORITIES.map((option) => (
          <option key={option} value={option}>
            P{option}
          </option>
        ))}
      </select>
    </form>
  )
}

function MiniMonth({ selected, today, onPick }: { selected: string; today: string; onPick: (iso: string) => void }) {
  const [anchor, setAnchor] = useState(() => selected.slice(0, 7))
  const [seenSelected, setSeenSelected] = useState(selected)
  if (seenSelected !== selected) {
    // Follow the day being viewed when it changes elsewhere.
    setSeenSelected(selected)
    setAnchor(selected.slice(0, 7))
  }

  const { title, days } = useMemo(() => {
    const first = parseISODate(`${anchor}-01`)
    // Weeks start on Monday.
    const lead = (first.getDay() + 6) % 7
    const start = addDaysISO(`${anchor}-01`, -lead)
    return {
      title: first.toLocaleDateString(undefined, {
        month: 'long',
        year: 'numeric',
      }),
      days: Array.from({ length: 42 }, (_, index) => addDaysISO(start, index)),
    }
  }, [anchor])

  function shift(months: number) {
    const date = parseISODate(`${anchor}-01`)
    date.setMonth(date.getMonth() + months)
    setAnchor(todayISO(date).slice(0, 7))
  }

  return (
    <div className="mt-6 px-1" data-testid="mini-month">
      <div className="mb-2 flex items-center justify-between pl-2">
        <span className="text-[15px] font-medium">{title}</span>
        <div className="flex">
          <button
            type="button"
            className="grid h-8 w-8 place-items-center rounded-full hover:bg-raised"
            onClick={() => shift(-1)}
            aria-label="Previous month"
          >
            <ChevronIcon direction="left" size={16} />
          </button>
          <button
            type="button"
            className="grid h-8 w-8 place-items-center rounded-full hover:bg-raised"
            onClick={() => shift(1)}
            aria-label="Next month"
          >
            <ChevronIcon direction="right" size={16} />
          </button>
        </div>
      </div>
      <div className="grid grid-cols-7 text-center text-[11px]">
        {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((label, index) => (
          <div key={index} className="py-1 font-medium text-muted">
            {label}
          </div>
        ))}
        {days.map((iso) => {
          const inMonth = iso.startsWith(anchor)
          const isToday = iso === today
          const isSelected = iso === selected
          return (
            <button
              key={iso}
              type="button"
              className={`mx-auto my-0.5 grid h-8 w-8 place-items-center rounded-full text-xs ${
                isToday
                  ? 'bg-accent font-semibold text-accent-ink'
                  : isSelected
                    ? 'bg-accent/20 font-medium text-accent'
                    : inMonth
                      ? 'text-ink hover:bg-raised'
                      : 'text-muted/70 hover:bg-raised'
              }`}
              onClick={() => onPick(iso)}
              aria-label={parseISODate(iso).toDateString()}
              aria-current={isSelected ? 'date' : undefined}
            >
              {parseISODate(iso).getDate()}
            </button>
          )
        })}
      </div>
    </div>
  )
}

/** " · in Build app › Design" for a step below level 1. */
function pathOf(plan: PlanItem[], itemId: string | undefined): string {
  if (!itemId) return ''
  const titles: string[] = []
  let current = plan.find((item) => item.id === itemId)
  while (current?.parentId) {
    const parentId: string = current.parentId
    current = plan.find((item) => item.id === parentId)
    if (current) titles.unshift(current.title)
  }
  return titles.length ? ` · in ${titles.join(' › ')}` : ''
}

function TierBadge({ level }: { level: number }) {
  return (
    <span
      className={`shrink-0 rounded-full px-1.5 text-[10px] font-semibold tracking-wide ${
        level === 1 ? 'bg-accent text-accent-ink' : level === 2 ? 'bg-surface text-ink' : 'border border-line text-muted'
      }`}
      title={`Level ${level}`}
    >
      {tierName(level)}
    </span>
  )
}

/**
 * A Plan activity waiting for a time, with its waiting steps nested under it. Drag it onto the
 * calendar to schedule its steps in order; drop another row on it to give that one its priority.
 */
const DO_OPEN_KEY = 'daylisted.doOpen'

/** The Unscheduled groups left open in Do, so they stay open between visits. */
function readDoOpen(): string[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(DO_OPEN_KEY) ?? '[]')
    return Array.isArray(saved) ? saved.filter((id): id is string => typeof id === 'string') : []
  } catch {
    return []
  }
}

function PlanListRow({
  calendar,
  item,
  level,
  rootPriority,
}: {
  calendar: CalendarController
  item: PlanItem
  level: number
  rootPriority: number
}) {
  // Folded by default, like the Plan; whatever you open stays open next time.
  const [open, setOpenState] = useState(() => readDoOpen().includes(item.id))
  const setOpen = (next: boolean) => {
    setOpenState(next)
    const others = readDoOpen().filter((id) => id !== item.id)
    localStorage.setItem(DO_OPEN_KEY, JSON.stringify(next ? [...others, item.id] : others))
  }
  const [over, setOver] = useState(false)
  // Just the title until clicked; a click shows its tier, length, priority and what's left to schedule.
  const [details, setDetails] = useState(false)
  const children = unscheduledChildren(calendar.plan, calendar.data.blocks, item.id)
  const waiting = leavesOf(calendar.plan, item.id).filter((leaf) => !isOnCalendar(calendar.data.blocks, leaf.id))
  // Dragging schedules only the steps still waiting; the chip shows the tier's full length.
  const minutes = waiting.reduce((sum, leaf) => sum + leaf.durationMinutes, 0)
  const total = totalMinutes(calendar.plan, item.id)
  const allSteps = childrenOf(calendar.plan, item.id).length
  return (
    <li data-testid={`unscheduled-${item.title}`} className={level === 1 ? 'pt-2 first:pt-0' : ''}>
      <div
        draggable
        onClick={onRowClick(() => setDetails(!details))}
        aria-expanded={details}
        onDragStart={(event) => {
          event.stopPropagation()
          planDrag.current = {
            id: item.id,
            title: item.title,
            durationMinutes: minutes,
          }
          activityDrag.current = null
          event.dataTransfer.setData(PLAN_MIME, item.id)
          event.dataTransfer.setData('text/plain', item.title)
          event.dataTransfer.effectAllowed = 'copyMove'
        }}
        onDragEnd={() => {
          planDrag.current = null
        }}
        onDragOver={(event) => {
          if (!event.dataTransfer.types.includes(PLAN_MIME) || planDrag.current?.id === item.id) return
          event.preventDefault()
          event.stopPropagation()
          event.dataTransfer.dropEffect = 'move'
          setOver(true)
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(event) => {
          setOver(false)
          const id = event.dataTransfer.getData(PLAN_MIME)
          if (!id || id === item.id) return
          event.preventDefault()
          event.stopPropagation()
          // From the calendar or Plan it comes off the calendar; either way it takes this row's priority.
          calendar.unschedulePlanItem(id, rootPriority)
        }}
        className={`group flex cursor-pointer items-center gap-1 rounded-lg py-1.5 pr-1.5 pl-2 active:cursor-grabbing ${tierRowClass(level)} ${
          over ? 'ring-2 ring-accent' : ''
        }`}
        style={{ marginLeft: (level - 1) * TIER_INDENT }}
        data-priority={rootPriority}
        data-level={level}
      >
        {children.length ? (
          <button
            type="button"
            className="grid h-5 w-5 shrink-0 place-items-center rounded-full text-[10px] text-muted hover:bg-surface"
            onClick={() => setOpen(!open)}
            aria-label={open ? `Hide steps of ${item.title}` : `Show steps of ${item.title}`}
          >
            <span className={`inline-block transition-transform ${open ? 'rotate-90' : ''}`}>▶</span>
          </button>
        ) : (
          <span className="w-5 shrink-0 text-center text-[10px] text-muted" aria-hidden>
            ⋮⋮
          </span>
        )}
        {details && level === 1 ? (
          <select
            className={`mr-0.5 shrink-0 appearance-none rounded-full px-2 py-0.5 text-center text-xs font-semibold tabular-nums ${
              rootPriority === 1 ? 'bg-accent text-accent-ink' : rootPriority <= 3 ? 'bg-surface text-ink' : 'border border-line text-muted'
            }`}
            value={rootPriority}
            onChange={(event) => calendar.setPlanPriority(item.id, Number(event.target.value))}
            aria-label={`Priority of ${item.title}`}
            title="Priority: 1 is do first, 10 is whenever"
            data-testid={`priority-${item.title}`}
          >
            {PRIORITIES.map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        ) : null}
        <div className="min-w-0 flex-1">
          <EditableTitle title={item.title} onSave={(title) => calendar.editPlanItem(item.id, { title })} editable={details} />
          {details ? (
            <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-muted">
              <TierBadge level={level} />
              <TimeEditor
                date={null}
                startMinutes={null}
                durationMinutes={total}
                lengthEditable={allSteps === 0}
                today={calendar.today}
                defaultDate={calendar.date}
                onTime={(day, start) => calendar.setPlanItemTime(item.id, day, start)}
                onLength={(value) => calendar.editPlanItem(item.id, { durationMinutes: value })}
                testId={`unscheduled-time-${item.title}`}
              />
              {allSteps ? <span className="truncate">{waiting.length} to schedule</span> : null}
            </div>
          ) : null}
        </div>
        <button
          type="button"
          className="grid h-6 w-6 place-items-center rounded-full text-muted opacity-0 group-hover:opacity-100 hover:bg-surface focus:opacity-100"
          onClick={() => calendar.deletePlanItem(item.id)}
          aria-label={`Remove ${item.title}`}
          title="Remove it everywhere"
        >
          ×
        </button>
      </div>
      {children.length && open ? (
        <ul className="mt-1 space-y-1">
          {children.map((child) => (
            <PlanListRow key={child.id} calendar={calendar} item={child} level={level + 1} rootPriority={rootPriority} />
          ))}
        </ul>
      ) : null}
    </li>
  )
}

/** The time chip for something already on the calendar: move it, resize it, or take it off. */
function BlockTime({ calendar, block, now = false }: { calendar: CalendarController; block: TimeBlock; now?: boolean }) {
  return (
    <TimeEditor
      now={now}
      date={block.date}
      startMinutes={block.startMinutes}
      durationMinutes={block.durationMinutes}
      today={calendar.today}
      defaultDate={calendar.date}
      onTime={(day, start) => calendar.moveBlock(block.id, { date: day, startMinutes: start })}
      onLength={(minutes) => calendar.resizeBlock(block.id, minutes)}
      onClear={() => calendar.unscheduleBlock(block.id)}
      testId={`block-time-${block.title}`}
    />
  )
}

/** A title you can click to rename: Enter or clicking away saves, Escape cancels. */
function EditableTitle({ title, onSave, editable = true }: { title: string; onSave: (title: string) => void; editable?: boolean }) {
  const [draft, setDraft] = useState<string | null>(null)
  const stop = (event: { stopPropagation: () => void }) => event.stopPropagation()
  const save = () => {
    const next = draft?.trim()
    setDraft(null)
    if (next && next !== title) onSave(next)
  }
  if (draft !== null) {
    return (
      <input
        autoFocus
        className="w-full rounded-md border border-accent bg-surface px-1.5 py-0.5 text-sm text-ink outline-none"
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onFocus={(event) => event.currentTarget.select()}
        onBlur={save}
        onKeyDown={(event) => {
          event.stopPropagation()
          if (event.key === 'Enter') save()
          if (event.key === 'Escape') setDraft(null)
        }}
        onClick={stop}
        onPointerDown={stop}
        onMouseDown={stop}
        aria-label="Rename"
        data-testid="rename-input"
      />
    )
  }
  if (!editable) {
    return (
      <div className="truncate text-sm">
        <span className="mr-1" aria-hidden="true">
          {titleEmojis(title)}
        </span>
        {title}
      </div>
    )
  }
  return (
    <div className="truncate text-sm">
      <span className="mr-1" aria-hidden="true">
        {titleEmojis(title)}
      </span>
      <span
        role="button"
        tabIndex={0}
        className="cursor-text rounded px-0.5 hover:bg-surface hover:underline hover:decoration-dotted"
        title="Click to rename"
        onClick={(event) => {
          event.stopPropagation()
          setDraft(title)
        }}
        onKeyDown={(event) => {
          if (event.key !== 'Enter') return
          event.stopPropagation()
          setDraft(title)
        }}
        data-testid={`rename-${title}`}
      >
        {title}
      </span>
    </div>
  )
}

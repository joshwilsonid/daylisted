import { useEffect, useMemo, useRef, useState, type DragEvent, type MouseEvent, type PointerEvent as ReactPointerEvent } from 'react'
import { layoutDay } from '../domain/blocks'
import { tasksForDate, type TaskOnDate } from '../domain/tasks'
import { formatHourLabel, parseISODate, shortRange, snapTo } from '../domain/time'
import { DAY_MINUTES, FIT_HOURS, MIN_DURATION, ZOOM_PX_PER_MINUTE, type TimeBlock, type Track } from '../domain/types'
import type { CalendarController } from '../state/useCalendar'
import { ACTIVITY_MIME, activityDrag } from './activityDrag'
import { PLAN_MIME, planDrag } from './planDrag'
import { markUnscheduledSpot, unscheduledSpotAt } from './unscheduledDrop'
import { BlockCard, TaskChip } from './BlockCard'

interface DayTimelineProps {
  calendar: CalendarController
  onOpenTasks: () => void
  /** Narrow, beside the Plan: hides the hint line. */
  compact?: boolean
}

interface DragState {
  id: string
  mode: 'move' | 'resize'
  originY: number
  startMinutes: number
  durationMinutes: number
  /** The event as it was when the drag began. */
  before: TimeBlock
}

type CalendarItem =
  | { kind: 'block'; id: string; startMinutes: number; durationMinutes: number; block: TimeBlock }
  | { kind: 'task'; id: string; startMinutes: number; durationMinutes: number; entry: TaskOnDate }

/** Task chips are a fixed height, like a short event. */
const TASK_CHIP_PX = 24

function timeZoneLabel(): string {
  try {
    return new Intl.DateTimeFormat(undefined, { timeZoneName: 'short' }).formatToParts(new Date()).find((part) => part.type === 'timeZoneName')?.value ?? ''
  } catch {
    return ''
  }
}

export function DayTimeline({ calendar, onOpenTasks, compact = false }: DayTimelineProps) {
  const scrollerRef = useRef<HTMLDivElement>(null)
  const [drag, setDrag] = useState<DragState | null>(null)
  // Kept in a ref: this effect re-subscribes on every change while dragging.
  const dropSpot = useRef<ReturnType<typeof unscheduledSpotAt>>(null)
  const [ghost, setGhost] = useState<{ x: number; y: number; title: string; priority?: number } | null>(null)
  const [dropPreview, setDropPreview] = useState<{ start: number; duration: number; title: string } | null>(null)
  /** Press-and-drag on empty calendar: where the press started and where the pointer is, in minutes. */
  const [draw, setDraw] = useState<{ anchor: number; current: number; top: number } | null>(null)
  /** A drag that drew an activity also fires a click; this swallows it. */
  const suppressClick = useRef(false)
  // Whole day: the 24 hours fit the height of the window, so nothing needs scrolling.
  const [fitHeight, setFitHeight] = useState(0)
  useEffect(() => {
    const node = scrollerRef.current
    if (!node) return
    const observer = new ResizeObserver(() => setFitHeight(node.clientHeight))
    observer.observe(node)
    return () => observer.disconnect()
  }, [])
  const fit = calendar.data.settings.fit ?? (calendar.data.settings.wholeDay ? 'whole' : undefined)
  const pxPerMinute =
    fit && fitHeight > 0 ? Math.max(0.3, (fitHeight - 24) / (FIT_HOURS[fit] * 60)) : ZOOM_PX_PER_MINUTE[calendar.data.settings.zoom]
  const dayHeight = DAY_MINUTES * pxPerMinute
  // Every drag and drop moves in 5-minute steps.
  const snap = MIN_DURATION
  const isToday = calendar.date === calendar.today

  /** "Goal › Milestone" for a step, so the calendar needs only one column. */
  const parentsOf = (block: TimeBlock) => {
    const titles: string[] = []
    let parentId = block.planItemId ? (calendar.plan.find((item) => item.id === block.planItemId)?.parentId ?? null) : null
    while (parentId) {
      const parent = calendar.plan.find((item) => item.id === parentId)
      if (!parent) break
      titles.unshift(parent.title)
      parentId = parent.parentId
    }
    return titles.join(' › ')
  }

  const dayTasks = useMemo(
    () => tasksForDate(calendar.tasks, calendar.date, calendar.today),
    [calendar.date, calendar.tasks, calendar.today],
  )
  const allDayTasks = dayTasks.filter((entry) => entry.task.time == null)

  const placed = useMemo(() => {
    const taskMinutes = Math.ceil(TASK_CHIP_PX / pxPerMinute)
    const items: CalendarItem[] = [
      ...calendar.dayBlocks.map((block) => ({ kind: 'block' as const, id: block.id, startMinutes: block.startMinutes, durationMinutes: block.durationMinutes, block })),
      ...dayTasks
        .filter((entry) => entry.task.time != null)
        .map((entry) => ({
          kind: 'task' as const,
          id: `task-${entry.task.id}`,
          startMinutes: entry.task.time ?? 0,
          durationMinutes: taskMinutes,
          entry,
        })),
    ]
    return layoutDay(items)
  }, [calendar.dayBlocks, dayTasks, pxPerMinute])

  useEffect(() => {
    const node = scrollerRef.current
    if (!node) return
    const target = calendar.date === calendar.today ? calendar.currentMinutes : 8 * 60
    node.scrollTop = Math.max(0, target * pxPerMinute - 160)
    // Only re-centre when the day or zoom changes, not every minute.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [calendar.date, calendar.today, pxPerMinute])

  useEffect(() => {
    const node = scrollerRef.current
    const block = calendar.dayBlocks.find((item) => item.id === calendar.selectedId)
    if (!node || !block) return
    const top = block.startMinutes * pxPerMinute
    const bottom = top + block.durationMinutes * pxPerMinute
    if (top < node.scrollTop + 24 || bottom > node.scrollTop + node.clientHeight - 24) {
      node.scrollTop = Math.max(0, top - 80)
    }
  }, [calendar.dayBlocks, calendar.selectedId, pxPerMinute])

  // The keyboard on a selected activity, unless the user is typing:
  // Backspace deletes, ↑/↓ move it 5 minutes, Shift+↑/↓ make it 5 minutes shorter or longer,
  // Space ticks it, Tab / Shift+Tab select the next or previous activity, Esc lets go.
  const { selectedId, deleteBlock } = calendar
  const keyState = useRef(calendar)
  useEffect(() => {
    keyState.current = calendar
  })
  useEffect(() => {
    if (!selectedId || drag) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || isEditable(event.target)) return
      const calendar = keyState.current
      const block = calendar.data.blocks.find((item) => item.id === selectedId)
      if (!block) return
      switch (event.key) {
        case 'Backspace':
        case 'Delete':
          if (event.repeat || event.altKey) return
          event.preventDefault()
          deleteBlock(selectedId)
          return
        case 'Escape':
          calendar.setSelectedId(null)
          return
        case 'ArrowUp':
        case 'ArrowDown': {
          event.preventDefault()
          const by = event.key === 'ArrowDown' ? MIN_DURATION : -MIN_DURATION
          if (event.shiftKey) calendar.resizeBlock(block.id, Math.max(MIN_DURATION, block.durationMinutes + by))
          else {
            const start = Math.max(0, Math.min(DAY_MINUTES - block.durationMinutes, block.startMinutes + by))
            if (start !== block.startMinutes) calendar.moveBlock(block.id, { startMinutes: start })
          }
          return
        }
        case ' ':
          event.preventDefault()
          calendar.toggleBlockDone(block.id)
          return
        case 'l':
        case 'L':
          event.preventDefault()
          calendar.notNow(block.id)
          return
        case 'Tab': {
          event.preventDefault()
          const day = calendar.dayBlocks.filter((item) => item.status !== 'skipped').sort((a, b) => a.startMinutes - b.startMinutes)
          const at = day.findIndex((item) => item.id === block.id)
          const next = day[(at + (event.shiftKey ? -1 : 1) + day.length) % day.length]
          if (next) calendar.setSelectedId(next.id)
          return
        }
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [selectedId, deleteBlock, drag])

  useEffect(() => {
    if (!drag) return

    const onMove = (event: PointerEvent) => {
      const deltaMinutes = (event.clientY - drag.originY) / pxPerMinute
      if (drag.mode === 'move') {
        // Dragged off the calendar onto the Unscheduled list: it stays put until dropped there.
        const spot = unscheduledSpotAt(event.clientX, event.clientY)
        dropSpot.current = spot
        markUnscheduledSpot(spot)
        setGhost(spot ? { x: event.clientX, y: event.clientY, title: drag.before.title, priority: spot.priority } : null)
        if (spot) {
          calendar.patchBlock(drag.id, { startMinutes: drag.before.startMinutes })
          return
        }
        calendar.patchBlock(drag.id, { startMinutes: snapTo(drag.startMinutes + deltaMinutes, snap) })
      } else {
        const nextDuration = Math.max(MIN_DURATION, snapTo(drag.durationMinutes + deltaMinutes, snap))
        calendar.patchBlock(drag.id, { durationMinutes: nextDuration })
      }
    }

    const onUp = () => {
      markUnscheduledSpot(null)
      setGhost(null)
      const spot = dropSpot.current
      dropSpot.current = null
      if (drag.mode === 'move' && spot) calendar.unscheduleBlock(drag.id, spot.priority)
      else if (drag.mode === 'move') calendar.settleMovedBlock(drag.id, drag.before)
      else {
        // Stretched into the next activity: that one moves along.
        const resized = calendar.data.blocks.find((block) => block.id === drag.id)
        if (resized) calendar.resizeBlock(drag.id, resized.durationMinutes)
      }
      setDrag(null)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    return () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
    }
  }, [calendar, drag, pxPerMinute, snap])

  function minutesAt(clientY: number, element: HTMLElement): number {
    const rect = element.getBoundingClientRect()
    return snapTo((clientY - rect.top) / pxPerMinute, snap)
  }

  /** A slot before now is something that happened: log it (done). After now it is a plan. Option logs any time. */
  function trackAt(startMinutes: number, altKey: boolean): Track {
    const past =
      calendar.date < calendar.today || (calendar.date === calendar.today && startMinutes < calendar.currentMinutes)
    return altKey || past ? 'actual' : 'planned'
  }

  /** A click on empty time adds nothing (only a drag does); it just lets go of the selected activity. */
  function clickEmpty(event: MouseEvent<HTMLDivElement>) {
    if (suppressClick.current) {
      suppressClick.current = false
      return
    }
    if (drag || event.target !== event.currentTarget) return
    calendar.setSelectedId(null)
  }

  /** Minutes at a pointer position on the day, to the nearest 5. */
  function fiveMinutesAt(clientY: number, top: number): number {
    return Math.min(DAY_MINUTES, Math.max(0, Math.round((clientY - top) / pxPerMinute / 5) * 5))
  }

  function startDraw(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || drag || event.target !== event.currentTarget) return
    const top = event.currentTarget.getBoundingClientRect().top
    const anchor = fiveMinutesAt(event.clientY, top)
    setDraw({ anchor, current: anchor, top })
  }

  useEffect(() => {
    if (!draw) return
    const onMove = (event: PointerEvent) => {
      const current = fiveMinutesAt(event.clientY, draw.top)
      if (current !== draw.current) setDraw({ ...draw, current })
    }
    const onUp = (event: PointerEvent) => {
      setDraw(null)
      const start = Math.min(draw.anchor, draw.current)
      const end = Math.max(draw.anchor, draw.current)
      // Barely moved: a click, which adds nothing.
      if (end - start < 5) return
      suppressClick.current = true
      const track = trackAt(start, event.altKey)
      calendar.addBlock({
        track,
        title: track === 'actual' ? 'Logged activity' : 'New activity',
        startMinutes: start,
        durationMinutes: Math.max(MIN_DURATION, end - start),
        source: 'manual',
        status: track === 'actual' ? 'done' : 'open',
        exact: true,
      })
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    return () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
    }
  })

  function startDrag(id: string, mode: DragState['mode'], event: ReactPointerEvent) {
    event.stopPropagation()
    event.preventDefault()
    const block = calendar.dayBlocks.find((item) => item.id === id)
    if (!block) return
    // preventDefault keeps focus where it was, so leave any text box: otherwise
    // Backspace would edit that box instead of deleting this event.
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
    calendar.setSelectedId(id)
    setDrag({ id, mode, originY: event.clientY, startMinutes: block.startMinutes, durationMinutes: block.durationMinutes, before: block })
  }

  function onDragOver(event: DragEvent<HTMLDivElement>) {
    const types = event.dataTransfer.types
    if (!types.includes(ACTIVITY_MIME) && !types.includes(PLAN_MIME)) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'copy'
    const activity = planDrag.current ?? activityDrag.current
    const duration = activity?.durationMinutes ?? 30
    const start = Math.min(minutesAt(event.clientY, event.currentTarget), DAY_MINUTES - duration)
    if (dropPreview?.start !== start) setDropPreview({ start, duration, title: activity?.title ?? 'Activity' })
  }

  function onDrop(event: DragEvent<HTMLDivElement>) {
    const planId = event.dataTransfer.getData(PLAN_MIME)
    const id = event.dataTransfer.getData(ACTIVITY_MIME)
    if (!id && !planId) return
    event.preventDefault()
    const duration = (planId ? planDrag.current : activityDrag.current)?.durationMinutes ?? 30
    const start = Math.max(0, Math.min(minutesAt(event.clientY, event.currentTarget), DAY_MINUTES - duration))
    setDropPreview(null)
    activityDrag.current = null
    planDrag.current = null
    // A Plan item goes on with all its steps in order; a list activity goes on as one.
    if (planId) calendar.schedulePlanItem(planId, start)
    else calendar.scheduleActivity(id, start)
  }

  function toggleTask(entry: TaskOnDate) {
    if (entry.done) calendar.undoTask(entry.task.id)
    else calendar.completeTask(entry.task.id)
  }

  const hours = Array.from({ length: 24 }, (_, hour) => hour)
  const date = parseISODate(calendar.date)
  const zone = timeZoneLabel()

  return (
    <section className="flex min-h-0 flex-1 flex-col" data-testid="day-timeline">
      {ghost ? (
        <div
          className="pointer-events-none fixed z-[80] rounded-lg bg-accent px-3 py-1.5 text-sm font-medium text-accent-ink shadow-2xl"
          style={{ left: ghost.x + 14, top: ghost.y + 10 }}
          data-testid="unschedule-ghost"
        >
          Unschedule “{ghost.title}”{ghost.priority ? ` at priority ${ghost.priority}` : ''}
        </div>
      ) : null}
      <div className="grid grid-cols-[72px_1fr] pt-4">
        <div />
        <div className="flex items-end justify-between pr-4 pl-3">
          <div className="flex w-14 flex-col items-center">
            <span className={`text-[11px] font-medium tracking-[0.08em] uppercase ${isToday ? 'text-accent' : 'text-muted'}`}>
              {date.toLocaleDateString(undefined, { weekday: 'short' })}
            </span>
            <span
              className={`mt-1 grid h-12 w-12 place-items-center rounded-full text-2xl ${
                isToday ? 'bg-accent font-medium text-accent-ink' : 'text-ink'
              }`}
              data-testid="day-number"
            >
              {date.getDate()}
            </span>
          </div>
          <p className={`hidden pb-1 text-[11px] text-muted ${compact ? '' : 'lg:block'}`}>
            Drag on empty time before now to log it · after now to plan it · or just tell the assistant
          </p>
        </div>
      </div>

      <div className="grid grid-cols-[72px_1fr] border-b border-line pt-2 pb-1.5">
        <div className="self-end pr-3 pb-0.5 text-right text-[10px] text-muted">{zone}</div>
        <div className="flex flex-col gap-0.5 pr-6 pl-1" data-testid="all-day">
          {allDayTasks.map((entry) => (
            <TaskChip
              key={entry.task.id}
              entry={entry}
              className="h-6 cursor-pointer"
              onToggle={() => toggleTask(entry)}
              onOpen={onOpenTasks}
            />
          ))}
        </div>
      </div>

      <div ref={scrollerRef} className="timeline-scroll min-h-0 flex-1 overflow-auto">
        <div className="relative grid grid-cols-[72px_1fr]" style={{ height: dayHeight + 16 }}>
          <div className="relative">
            {hours.slice(1).map((hour) => (
              <div
                key={hour}
                className="absolute right-3 text-[11px] text-muted"
                style={{ top: hour * 60 * pxPerMinute - 8 }}
              >
                {formatHourLabel(hour)}
              </div>
            ))}
          </div>

          <div
            className="relative mr-6 border-l border-line"
            style={{ height: dayHeight }}
            onClick={clickEmpty}
            onPointerDown={startDraw}
            onDragOver={onDragOver}
            onDragLeave={(event) => {
              if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setDropPreview(null)
            }}
            onDrop={onDrop}
            data-testid="track-day"
          >
            {hours.map((hour) => (
              <div
                key={hour}
                className="pointer-events-none absolute -left-2 right-0 border-t border-line"
                style={{ top: hour * 60 * pxPerMinute }}
              />
            ))}

            {placed.map(({ item, leftPct, widthPct, depth }) => {
              const left = `calc(${leftPct}% + 1px)`
              const width = `calc(${widthPct}% - 2px)`
              if (item.kind === 'task') {
                return (
                  <TaskChip
                    key={item.id}
                    entry={item.entry}
                    className="absolute cursor-pointer"
                    style={{ top: item.startMinutes * pxPerMinute, height: TASK_CHIP_PX, left, width, zIndex: 2 + depth }}
                    onToggle={() => toggleTask(item.entry)}
                    onOpen={onOpenTasks}
                  />
                )
              }
              const block = item.block
              const selected = calendar.selectedId === block.id
              return (
                <BlockCard
                  key={block.id}
                  block={block}
                  parents={parentsOf(block)}
                  top={block.startMinutes * pxPerMinute}
                  height={block.durationMinutes * pxPerMinute}
                  left={left}
                  width={width}
                  zIndex={selected ? 30 : 1 + depth}
                  selected={selected}
                  happeningNow={
                    isToday &&
                    block.startMinutes <= calendar.currentMinutes &&
                    calendar.currentMinutes < block.startMinutes + block.durationMinutes
                  }
                  onSelect={() => calendar.setSelectedId(block.id)}
                  onMoveStart={(event) => startDrag(block.id, 'move', event)}
                  onResizeStart={(event) => startDrag(block.id, 'resize', event)}
                  onToggleDone={() => calendar.toggleBlockDone(block.id)}
                />
              )
            })}

            {dropPreview ? (
              <div
                className="pointer-events-none absolute inset-x-0 z-40 rounded-md border-2 border-dashed border-line-strong bg-white/5 px-2 py-1 text-[13px] font-medium text-ink"
                style={{ top: dropPreview.start * pxPerMinute, height: Math.max(dropPreview.duration * pxPerMinute, 20) }}
                data-testid="drop-preview"
              >
                {dropPreview.title}
              </div>
            ) : null}

            {draw && Math.abs(draw.current - draw.anchor) >= 5 ? (
              <div
                className="pointer-events-none absolute inset-x-0 z-40 rounded-md border-2 border-dashed border-line-strong bg-white/10 px-2 py-1 text-[13px] font-medium text-ink"
                style={{
                  top: Math.min(draw.anchor, draw.current) * pxPerMinute,
                  height: Math.max(Math.abs(draw.current - draw.anchor), MIN_DURATION) * pxPerMinute,
                }}
                data-testid="draw-preview"
              >
                {shortRange(Math.min(draw.anchor, draw.current), Math.max(MIN_DURATION, Math.abs(draw.current - draw.anchor)))}
              </div>
            ) : null}

            {isToday ? (
              <div
                className="pointer-events-none absolute -left-1.5 right-0 z-50"
                style={{ top: calendar.currentMinutes * pxPerMinute }}
                data-testid="now-indicator"
              >
                <div className="relative">
                  <div className="absolute -top-1.5 left-0 h-3 w-3 rounded-full bg-now" />
                  <div className="ml-1.5 h-0.5 bg-now" />
                </div>
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </section>
  )
}

function isEditable(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  return target.isContentEditable || target.closest('input, textarea, select, [contenteditable="true"]') !== null
}

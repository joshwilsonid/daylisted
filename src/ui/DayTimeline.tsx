import { useEffect, useMemo, useRef, useState, type DragEvent, type MouseEvent, type PointerEvent as ReactPointerEvent } from 'react'
import { layoutDay } from '../domain/blocks'
import { goalColor } from '../domain/universal'
import { ColourPicker } from './ColourPicker'
import { ZoomControl } from './ZoomControl'
import { tasksForDate, type TaskOnDate } from '../domain/tasks'
import { formatHourLabel, parseISODate, shortClock, shortRange, snapTo } from '../domain/time'
import { DAY_MINUTES, FIT_HOURS, MIN_DURATION, ZOOM_PX_PER_MINUTE, type TimeBlock, type Track } from '../domain/types'
import type { CalendarController } from '../state/useCalendar'
import { ACTIVITY_MIME, activityDrag } from './activityDrag'
import { PLAN_MIME, planDrag } from './planDrag'
import { markUnscheduledSpot, unscheduledSpotAt } from './unscheduledDrop'
import { isFixed } from '../domain/blocks'
import { drawnToNow } from '../domain/reschedule'
import { waitingOn } from '../domain/plan'
import { BlockCard, TaskChip } from './BlockCard'

interface DayTimelineProps {
  calendar: CalendarController
  onOpenTasks: () => void
}

interface DragState {
  id: string
  /** Its whole, its bottom edge (when it ends), or its top edge (when it starts). */
  mode: 'move' | 'resize' | 'start'
  originY: number
  startMinutes: number
  durationMinutes: number
  /** The event as it was when the drag began. */
  before: TimeBlock
  /** Dragging the top edge: the earliest it can start, where the one before it ends. */
  earliest?: number
  /** Dragging the bottom edge: the latest it can end, where the one after it starts. */
  latest?: number
  /** Dragging several picked activities together: their ids, and the earliest start and latest end. */
  group?: { ids: string[]; first: number; last: number }
}

type CalendarItem =
  | { kind: 'block'; id: string; startMinutes: number; durationMinutes: number; block: TimeBlock }
  | { kind: 'task'; id: string; startMinutes: number; durationMinutes: number; entry: TaskOnDate }

/** Task chips are a fixed height, like a short event. */
const TASK_CHIP_PX = 24
/** The strip down the right edge kept free of activities, for dragging in new ones. */
const DRAW_GUTTER_PX = 44

function timeZoneLabel(): string {
  try {
    return new Intl.DateTimeFormat(undefined, { timeZoneName: 'short' }).formatToParts(new Date()).find((part) => part.type === 'timeZoneName')?.value ?? ''
  } catch {
    return ''
  }
}

export function DayTimeline({ calendar, onOpenTasks }: DayTimelineProps) {
  const scrollerRef = useRef<HTMLDivElement>(null)
  const [drag, setDrag] = useState<DragState | null>(null)
  /** The pointer moved during this drag (so letting go isn't a click). */
  const dragMoved = useRef(false)
  /** Set for the click that follows the end of a drag, so it doesn't open the card. */
  const dragClick = useRef(false)
  // Kept in a ref: this effect re-subscribes on every change while dragging.
  const dropSpot = useRef<ReturnType<typeof unscheduledSpotAt>>(null)
  const [ghost, setGhost] = useState<{ x: number; y: number; title: string; priority?: number } | null>(null)
  const [dropPreview, setDropPreview] = useState<{ start: number; duration: number; title: string } | null>(null)
  /** Press-and-drag on empty calendar: where the press started and where the pointer is, in minutes. */
  const [draw, setDraw] = useState<{ anchor: number; current: number; top: number } | null>(null)
  /** The track, and the strip down its right edge where dragging adds an activity. */
  const trackRef = useRef<HTMLDivElement>(null)
  const gutterRef = useRef<HTMLDivElement>(null)
  /** Drag down the hour labels: a box that selects the activities it touches. */
  const [box, setBox] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null)
  /** Activities picked with the box, for recolouring together. */
  const [picked, setPicked] = useState<Set<string>>(() => new Set())
  /** How far (in minutes) the picked group has been dragged so far: drawn live, saved on letting go. */
  const [groupDelta, setGroupDelta] = useState(0)
  const groupDeltaRef = useRef(0)
  /** The length an edge has been dragged to: letting go can come before the calendar has caught up. */
  const edgeLength = useRef<number | null>(null)
  const clearPicked = () => setPicked((current) => (current.size ? new Set() : current))
  // Another day: nothing picked.
  const [pickedDate, setPickedDate] = useState(calendar.date)
  if (pickedDate !== calendar.date) {
    setPickedDate(calendar.date)
    setPicked(new Set())
  }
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
  // Pinch on a trackpad (or ⌘/Ctrl + scroll) zooms the calendar, one step per pinch.
  const zoomBy = calendar.zoomBy
  useEffect(() => {
    const node = scrollerRef.current
    if (!node) return
    let pinched = 0
    let resting = 0
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return
      event.preventDefault()
      pinched += event.deltaY
      window.clearTimeout(resting)
      resting = window.setTimeout(() => (pinched = 0), 250)
      if (Math.abs(pinched) < 40) return
      zoomBy(pinched > 0 ? -1 : 1)
      pinched = 0
    }
    node.addEventListener('wheel', onWheel, { passive: false })
    return () => {
      node.removeEventListener('wheel', onWheel)
      window.clearTimeout(resting)
    }
  }, [zoomBy])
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
    // Today opens with now in the middle; other days on the morning.
    node.scrollTop =
      calendar.date === calendar.today ? calendar.currentMinutes * pxPerMinute - node.clientHeight / 2 : 8 * 60 * pxPerMinute - 160
    // Only re-centre when the day or zoom changes, not every minute.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [calendar.date, calendar.today, pxPerMinute])

  // The Now button (or T) brings the current time back to the middle, wherever the calendar was scrolled to.
  useEffect(() => {
    const node = scrollerRef.current
    if (!node || calendar.todayJump === 0) return
    node.scrollTo({ top: calendar.currentMinutes * pxPerMinute - node.clientHeight / 2, behavior: 'smooth' })
    // Only when Now is pressed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [calendar.todayJump])

  useEffect(() => {
    // Not while it's being dragged, nor on letting go: the calendar would jump under the pointer.
    if (drag || dragClick.current) return
    const node = scrollerRef.current
    const block = calendar.dayBlocks.find((item) => item.id === calendar.selectedId)
    if (!node || !block) return
    const top = block.startMinutes * pxPerMinute
    const bottom = top + block.durationMinutes * pxPerMinute
    if (top < node.scrollTop + 24 || bottom > node.scrollTop + node.clientHeight - 24) {
      node.scrollTop = Math.max(0, top - 80)
    }
    // Only when the activity or the selection changes, not when a drag begins or ends.
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
            if (isFixed(block)) calendar.tellFixed(block)
            else if (start !== block.startMinutes) calendar.moveBlock(block.id, { startMinutes: start })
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
      const first = !dragMoved.current
      if (Math.abs(event.clientY - drag.originY) > 3) dragMoved.current = true
      // Fixed: it stays where it is, and says so.
      if (drag.mode !== 'resize' && !drag.group && isFixed(drag.before)) {
        if (first && dragMoved.current) calendar.tellFixed(drag.before)
        return
      }
      const deltaMinutes = (event.clientY - drag.originY) / pxPerMinute
      if (drag.group) {
        // The whole group moves by the same amount, and stays within the day.
        const { first, last } = drag.group
        const delta = Math.max(-first, Math.min(DAY_MINUTES - last, snapTo(deltaMinutes, snap)))
        groupDeltaRef.current = delta
        setGroupDelta(delta)
        return
      }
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
      } else if (drag.mode === 'start') {
        // It still ends when it did.
        const end = drag.startMinutes + drag.durationMinutes
        const start = Math.min(end - MIN_DURATION, Math.max(drag.earliest ?? 0, snapTo(drag.startMinutes + deltaMinutes, snap)))
        if (!dragMoved.current) return
        edgeLength.current = end - start
        calendar.patchBlock(drag.id, { startMinutes: start, durationMinutes: end - start })
      } else {
        // It stops where the next one starts, as the top edge does at the one before.
        if (!dragMoved.current) return
        const longest = (drag.latest ?? DAY_MINUTES) - drag.startMinutes
        const nextDuration = Math.max(MIN_DURATION, Math.min(longest, snapTo(drag.durationMinutes + deltaMinutes, snap)))
        edgeLength.current = nextDuration
        calendar.patchBlock(drag.id, { durationMinutes: nextDuration })
      }
    }

    const onUp = () => {
      if (drag.group) {
        const delta = groupDeltaRef.current
        groupDeltaRef.current = 0
        setGroupDelta(0)
        if (delta) calendar.moveBlocksBy(drag.group.ids, delta)
        setDrag(null)
        if (dragMoved.current) {
          dragClick.current = true
          window.setTimeout(() => (dragClick.current = false), 0)
        }
        return
      }
      markUnscheduledSpot(null)
      setGhost(null)
      const spot = dropSpot.current
      dropSpot.current = null
      if (drag.mode !== 'resize' && isFixed(drag.before)) {
        // Nothing moved.
      } else if (drag.mode === 'move' && spot) calendar.unscheduleBlock(drag.id, spot.priority)
      else if (drag.mode === 'move') calendar.settleMovedBlock(drag.id, drag.before)
      else if (edgeLength.current !== null) {
        calendar.resizeBlock(drag.id, edgeLength.current)
      }
      setDrag(null)
      // Letting go after a drag also fires a click: that one shouldn't open the card.
      if (dragMoved.current) {
        dragClick.current = true
        window.setTimeout(() => (dragClick.current = false), 0)
      }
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
    clearPicked()
  }

  /** Minutes at a pointer position on the day, to the nearest 5. */
  function fiveMinutesAt(clientY: number, top: number): number {
    return Math.min(DAY_MINUTES, Math.max(0, Math.round((clientY - top) / pxPerMinute / 5) * 5))
  }

  /** A press on empty calendar (or the right-hand strip, beside activities) draws a new activity. */
  function startDraw(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || drag) return
    if (event.target !== event.currentTarget && event.target !== gutterRef.current) return
    const top = event.currentTarget.getBoundingClientRect().top
    const anchor = fiveMinutesAt(event.clientY, top)
    setDraw({ anchor, current: anchor, top })
  }

  // Dragging the selection box: everything it touches is picked when it is let go.
  useEffect(() => {
    if (!box) return
    const onMove = (event: PointerEvent) => setBox((current) => (current ? { ...current, x1: event.clientX, y1: event.clientY } : current))
    const onUp = (event: PointerEvent) => {
      setBox(null)
      const left = Math.min(box.x0, box.x1)
      const right = Math.max(box.x0, box.x1)
      const top = Math.min(box.y0, box.y1)
      const bottom = Math.max(box.y0, box.y1)
      // Barely moved: a click on empty time (it lets go of anything selected).
      if (right - left < 6 && bottom - top < 6) return
      suppressClick.current = true
      const cards = [...(trackRef.current?.querySelectorAll<HTMLElement>('[data-block-id]') ?? [])]
      const ids = cards
        .filter((card) => {
          const rect = card.getBoundingClientRect()
          return rect.left < right && rect.right > left && rect.top < bottom && rect.bottom > top
        })
        .map((card) => card.dataset.blockId!)
      // With ⌘/Ctrl held, the box adds to what is already picked.
      const keep = event.metaKey || event.ctrlKey
      calendar.setSelectedId(null)
      setPicked((current) => new Set([...(keep ? current : []), ...ids]))
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    return () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
    }
  }, [box, calendar])

  // Esc lets go of the picked activities; Backspace takes them off the calendar together.
  useEffect(() => {
    if (!picked.size) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isEditable(event.target)) setPicked(new Set())
      if ((event.key === 'Backspace' || event.key === 'Delete') && !event.repeat && !event.metaKey && !event.ctrlKey && !event.altKey && !isEditable(event.target)) {
        event.preventDefault()
        keyState.current.unscheduleBlocks([...picked])
        setPicked(new Set())
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [picked])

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
    // ⌘/Ctrl-press is for picking (on click), not moving.
    if (event.metaKey || event.ctrlKey) return
    const block = calendar.dayBlocks.find((item) => item.id === id)
    if (!block) return
    // preventDefault keeps focus where it was, so leave any text box: otherwise
    // Backspace would edit that box instead of deleting this event.
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
    // Pressing doesn't open the card: only a click (let go without dragging) does.
    dragMoved.current = false
    edgeLength.current = null
    // Pressing one of several picked activities drags them all, as a fixed group.
    const members =
      mode === 'move' && picked.size > 1 && picked.has(id) && !isFixed(block)
        ? calendar.dayBlocks.filter((item) => picked.has(item.id) && !isFixed(item))
        : []
    const group = members.length > 1
      ? {
          ids: members.map((item) => item.id),
          first: Math.min(...members.map((item) => item.startMinutes)),
          last: Math.max(...members.map((item) => item.startMinutes + item.durationMinutes)),
        }
      : undefined
    const earliest =
      mode === 'start'
        ? Math.max(0, ...calendar.dayBlocks.filter((item) => item.id !== id && item.status !== 'skipped' && item.startMinutes < block.startMinutes).map((item) => Math.min(block.startMinutes, item.startMinutes + item.durationMinutes)))
        : undefined
    const blockEnd = block.startMinutes + block.durationMinutes
    const latest =
      mode === 'resize'
        ? Math.min(DAY_MINUTES, ...calendar.dayBlocks.filter((item) => item.id !== id && item.status !== 'skipped' && item.startMinutes + item.durationMinutes > blockEnd).map((item) => Math.max(blockEnd, item.startMinutes)))
        : undefined
    setDrag({ id, mode, earliest, latest, originY: event.clientY, startMinutes: block.startMinutes, durationMinutes: block.durationMinutes, before: block, group })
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
    <section className="relative flex min-h-0 flex-1 flex-col" data-testid="day-timeline">
      {picked.size ? (
        <PickedColours
          count={picked.size}
          planIds={[...new Set(calendar.dayBlocks.filter((block) => picked.has(block.id) && block.planItemId).map((block) => block.planItemId!))]}
          calendar={calendar}
          onUnschedule={() => {
            calendar.unscheduleBlocks([...picked])
            setPicked(new Set())
          }}
          onDone={() => setPicked(new Set())}
        />
      ) : null}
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
          <div className="flex items-end gap-4">
            <ZoomControl calendar={calendar} height={fitHeight} />
          </div>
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
          {/* Dragging from the hour labels also draws a selection box. */}
          <div
            className="relative cursor-default select-none"
            onPointerDown={(event) => {
              if (event.button !== 0 || drag) return
              event.preventDefault()
              setBox({ x0: event.clientX, y0: event.clientY, x1: event.clientX, y1: event.clientY })
            }}
            data-testid="hour-labels"
          >
            {hours
              .slice(1)
              // An hour label the current time would cover steps aside.
              .filter((hour) => !isToday || Math.abs(hour * 60 - calendar.currentMinutes) * pxPerMinute >= 18)
              .map((hour) => (
                <div
                  key={hour}
                  className="absolute right-3 text-[11px] text-muted"
                  style={{ top: hour * 60 * pxPerMinute - 8 }}
                >
                  {formatHourLabel(hour)}
                </div>
              ))}
            {/* The current time, beside its line. */}
            {isToday ? (
              <div
                className="pointer-events-none absolute right-2.5 z-10 -translate-y-1/2 text-xs font-semibold whitespace-nowrap tabular-nums text-now-line"
                style={{ top: calendar.currentMinutes * pxPerMinute }}
                data-testid="now-time"
              >
                {shortClock(calendar.currentMinutes)}
              </div>
            ) : null}
          </div>

          <div
            className="relative mr-6 border-l border-line"
            style={{ height: dayHeight }}
            onClick={clickEmpty}
            ref={trackRef}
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

            {/* The drag-in strip: marked faintly, and clicks go through to the calendar beneath. */}
            {/* Drag down this strip to add an activity, even beside others. */}
            <div
              ref={gutterRef}
              className="group absolute inset-y-0 right-0 cursor-crosshair border-l border-dashed border-line/70 hover:bg-white/5"
              style={{ width: DRAW_GUTTER_PX }}
              title="Drag down here to add an activity"
              data-testid="draw-gutter"
            >
              <span className="pointer-events-none sticky top-2 mt-2 block text-center text-lg leading-none text-muted group-hover:text-ink" aria-hidden>
                +
              </span>
            </div>

            {box ? (
              <div
                className="pointer-events-none fixed z-40 rounded-md border border-accent/70 bg-accent/10"
                style={{
                  left: Math.min(box.x0, box.x1),
                  top: Math.min(box.y0, box.y1),
                  width: Math.abs(box.x1 - box.x0),
                  height: Math.abs(box.y1 - box.y0),
                }}
                data-testid="select-box"
              />
            ) : null}

            {placed.map(({ item, leftPct, widthPct, depth }) => {
              // Activities stop short of the right edge: that strip is always free calendar, so a new
              // activity can be dragged in at any time, even beside (or over a cancelled) one.
              const left = `calc((100% - ${DRAW_GUTTER_PX}px) * ${leftPct / 100} + 1px)`
              const width = `calc((100% - ${DRAW_GUTTER_PX}px) * ${widthPct / 100} - 2px)`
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
              const drawn = drag?.id === block.id ? block : drawnToNow(block, calendar.today, calendar.currentMinutes)
              const selected = calendar.selectedId === block.id || picked.has(block.id)
              return (
                <BlockCard
                  key={block.id}
                  block={drawn}
                  parents={parentsOf(block)}
                  goal={goalColor(calendar.plan, block.planItemId)}
                  emoji={calendar.plan.find((item) => item.id === block.planItemId)?.emoji}
                  waitsFor={block.planItemId && block.status === 'open' ? waitingOn(calendar.plan, calendar.data.blocks, block.planItemId)?.title : undefined}
                  past={calendar.date < calendar.today || (isToday && block.startMinutes + block.durationMinutes <= calendar.currentMinutes)}
                  top={(block.startMinutes + (drag?.group?.ids.includes(block.id) ? groupDelta : 0)) * pxPerMinute}
                  height={drawn.durationMinutes * pxPerMinute}
                  left={left}
                  width={width}
                  zIndex={selected ? 30 : 1 + depth}
                  selected={selected}
                  happeningNow={
                    isToday &&
                    block.startMinutes <= calendar.currentMinutes &&
                    calendar.currentMinutes < block.startMinutes + block.durationMinutes
                  }
                  onSelect={(toggle) => {
                    if (dragClick.current) return
                    if (toggle) {
                      // ⌘-click: add it to the selection of several, or take it out. A single selected
                      // activity joins the selection too.
                      const next = new Set(picked)
                      if (calendar.selectedId && calendar.selectedId !== block.id) next.add(calendar.selectedId)
                      if (next.has(block.id)) next.delete(block.id)
                      else next.add(block.id)
                      calendar.setSelectedId(null)
                      setPicked(next)
                      return
                    }
                    clearPicked()
                    if (!dragClick.current) calendar.setSelectedId(block.id)
                  }}
                  onMoveStart={(event) => startDrag(block.id, 'move', event)}
                  onStartEdge={(event) => startDrag(block.id, 'start', event)}
                  onResizeStart={(event) => startDrag(block.id, 'resize', event)}
                  onToggleDone={() => calendar.toggleBlockDone(block.id)}
                  onCancel={() => calendar.setStatus(block.id, 'skipped')}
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
                  <div className="absolute -top-1.5 left-0 h-3 w-3 rounded-full bg-now-line shadow-[0_0_0_1px_rgba(0,0,0,0.45)]" />
                  <div className="ml-1.5 h-0.5 bg-now-line shadow-[0_0_0_1px_rgba(0,0,0,0.45)]" />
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

/** The activities picked with the selection box: take them off the calendar or recolour them together. Esc or X lets go. */
function PickedColours({
  count,
  planIds,
  calendar,
  onUnschedule,
  onDone,
}: {
  count: number
  planIds: string[]
  calendar: CalendarController
  onUnschedule: () => void
  onDone: () => void
}) {
  const colours = new Set(planIds.map((id) => calendar.plan.find((item) => item.id === id)?.color))
  const shared = colours.size === 1 ? [...colours][0] : undefined
  return (
    <div
      className="absolute top-24 right-6 z-[70] rounded-2xl border border-line bg-raised p-4 shadow-2xl"
      role="dialog"
      aria-label={`${count} selected`}
      onPointerDown={(event) => event.stopPropagation()}
      data-testid="picked-colours"
    >
      <div className="mb-3 flex items-center justify-between gap-4">
        <span className="text-sm font-medium">
          {count} {count === 1 ? 'activity' : 'activities'} selected
        </span>
        <button
          type="button"
          className="grid h-8 w-8 place-items-center rounded-full text-lg leading-none text-ink hover:bg-raised-hover"
          onClick={onDone}
          aria-label="Let go of them"
          title="Let go of them (Esc)"
          data-testid="picked-done"
        >
          ×
        </button>
      </div>
      <button
        type="button"
        className="mb-4 w-full rounded-full bg-accent px-3 py-1.5 text-sm font-medium text-accent-ink hover:opacity-90"
        onClick={onUnschedule}
        title="Take them off the calendar, back to Unscheduled (Backspace)"
        data-testid="picked-unschedule"
      >
        Unschedule
      </button>
      <ColourPicker value={shared} onChange={(color) => calendar.setColors(planIds, color)} />
    </div>
  )
}

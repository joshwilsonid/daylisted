import { useEffect, useMemo, useRef, useState, type MouseEvent, type PointerEvent as ReactPointerEvent } from 'react'
import { blocksForTrack, layoutTrack } from '../domain/blocks'
import { formatHourLabel, snapTo } from '../domain/time'
import { DAY_MINUTES, ZOOM_PX_PER_MINUTE, type Track } from '../domain/types'
import type { CalendarController } from '../state/useCalendar'
import { BlockCard } from './BlockCard'

interface DayTimelineProps {
  calendar: CalendarController
}

interface DragState {
  id: string
  mode: 'move' | 'resize'
  originY: number
  startMinutes: number
  durationMinutes: number
}

export function DayTimeline({ calendar }: DayTimelineProps) {
  const scrollerRef = useRef<HTMLDivElement>(null)
  const [drag, setDrag] = useState<DragState | null>(null)
  const pxPerMinute = ZOOM_PX_PER_MINUTE[calendar.data.settings.zoom]
  const dayHeight = DAY_MINUTES * pxPerMinute
  const snap = calendar.data.settings.snapMinutes

  const planned = useMemo(() => layoutTrack(blocksForTrack(calendar.dayBlocks, calendar.date, 'planned')), [calendar.dayBlocks, calendar.date])
  const actual = useMemo(() => layoutTrack(blocksForTrack(calendar.dayBlocks, calendar.date, 'actual')), [calendar.dayBlocks, calendar.date])

  useEffect(() => {
    const node = scrollerRef.current
    if (!node) return
    const target = calendar.date === calendar.today ? calendar.currentMinutes : 8 * 60
    node.scrollTop = Math.max(0, target * pxPerMinute - 120)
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

  useEffect(() => {
    if (!drag) return

    const onMove = (event: PointerEvent) => {
      const deltaMinutes = (event.clientY - drag.originY) / pxPerMinute
      if (drag.mode === 'move') {
        const nextStart = snapTo(drag.startMinutes + deltaMinutes, snap)
        calendar.patchBlock(drag.id, { startMinutes: nextStart })
      } else {
        const nextDuration = Math.max(10, snapTo(drag.durationMinutes + deltaMinutes, snap === 15 ? 5 : snap === 10 ? 10 : snap))
        calendar.patchBlock(drag.id, { durationMinutes: nextDuration })
      }
    }

    const onUp = () => setDrag(null)
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    return () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
    }
  }, [calendar, drag, pxPerMinute, snap])

  function minutesFromEvent(event: MouseEvent<HTMLDivElement>): number {
    const rect = event.currentTarget.getBoundingClientRect()
    return snapTo((event.clientY - rect.top) / pxPerMinute, snap)
  }

  function addAt(track: Track, event: MouseEvent<HTMLDivElement>) {
    if (drag) return
    const startMinutes = minutesFromEvent(event)
    calendar.addBlock({
      track,
      title: track === 'actual' ? 'Logged activity' : 'New 10-minute block',
      startMinutes,
      durationMinutes: snap === 15 ? 15 : 10,
      source: 'manual',
      status: track === 'actual' ? 'done' : 'open',
    })
  }

  function startDrag(id: string, mode: DragState['mode'], event: ReactPointerEvent) {
    event.stopPropagation()
    event.preventDefault()
    const block = calendar.dayBlocks.find((item) => item.id === id)
    if (!block) return
    calendar.setSelectedId(id)
    setDrag({
      id,
      mode,
      originY: event.clientY,
      startMinutes: block.startMinutes,
      durationMinutes: block.durationMinutes,
    })
  }

  const hours = Array.from({ length: 24 }, (_, hour) => hour)
  const showNow = calendar.date === calendar.today

  return (
    <section className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center gap-2 border-b border-line bg-surface px-4 py-2">
        <button
          type="button"
          className="rounded-lg bg-planned px-3 py-1.5 text-sm text-white"
          onClick={() => calendar.addQuickBlock('planned', 10)}
          data-testid="add-10-planned"
        >
          + 10 min planned
        </button>
        <button
          type="button"
          className="rounded-lg bg-actual px-3 py-1.5 text-sm text-white"
          onClick={() => calendar.addQuickBlock('actual', 10)}
          data-testid="add-10-actual"
        >
          + 10 min actual
        </button>
        <p className="ml-auto hidden text-xs text-muted md:block">Click a track to add a block. Drag to move, pull the bottom edge to resize.</p>
      </div>

      <div className="grid grid-cols-[64px_1fr_1fr] border-b border-line bg-paper px-0 text-xs font-medium uppercase tracking-[0.12em] text-muted">
        <div className="px-3 py-2">Time</div>
        <div className="border-l border-line px-3 py-2 text-planned">Planned</div>
        <div className="border-l border-line px-3 py-2 text-actual">Actual</div>
      </div>

      <div ref={scrollerRef} className="timeline-scroll min-h-0 flex-1 overflow-auto bg-surface">
        <div className="relative grid grid-cols-[64px_1fr_1fr]" style={{ height: dayHeight }}>
          <div className="relative border-r border-line">
            {hours.map((hour) => (
              <div
                key={hour}
                className="absolute right-2 font-mono text-[11px] text-muted"
                style={{ top: hour * 60 * pxPerMinute - 7 }}
              >
                {formatHourLabel(hour)}
              </div>
            ))}
          </div>

          {(['planned', 'actual'] as const).map((track) => {
            const laidOut = track === 'planned' ? planned : actual
            return (
              <div
                key={track}
                className="relative border-r border-line"
                onClick={(event) => addAt(track, event)}
                data-testid={`track-${track}`}
              >
                {hours.map((hour) => (
                  <div
                    key={hour}
                    className="absolute inset-x-0 border-t border-line/80"
                    style={{ top: hour * 60 * pxPerMinute }}
                  />
                ))}
                {snap <= 15
                  ? hours.flatMap((hour) =>
                      [snap, snap * 2, snap * 3].filter((offset) => offset < 60).map((offset) => (
                        <div
                          key={`${hour}-${offset}`}
                          className="absolute inset-x-0 border-t border-dashed border-line/50"
                          style={{ top: (hour * 60 + offset) * pxPerMinute }}
                        />
                      )),
                    )
                  : null}

                {laidOut.map(({ block, column, columns }) => (
                  <BlockCard
                    key={block.id}
                    block={block}
                    top={block.startMinutes * pxPerMinute}
                    height={block.durationMinutes * pxPerMinute}
                    leftPct={(column / columns) * 100}
                    widthPct={100 / columns}
                    selected={calendar.selectedId === block.id}
                    onSelect={() => calendar.setSelectedId(block.id)}
                    onMoveStart={(event) => startDrag(block.id, 'move', event)}
                    onResizeStart={(event) => startDrag(block.id, 'resize', event)}
                    onLogActual={block.track === 'planned' ? () => calendar.logPlannedAsActual(block.id) : undefined}
                    onDone={block.track === 'planned' ? () => calendar.setStatus(block.id, 'done') : undefined}
                    onSkip={block.track === 'planned' ? () => calendar.setStatus(block.id, 'skipped') : undefined}
                    onDelete={() => calendar.deleteBlock(block.id)}
                  />
                ))}
              </div>
            )
          })}

          {showNow ? (
            <div
              className="pointer-events-none absolute right-0 left-16 z-10"
              style={{ top: calendar.currentMinutes * pxPerMinute }}
              data-testid="now-indicator"
            >
              <div className="relative">
                <div className="absolute -left-1.5 -top-1.5 h-3 w-3 rounded-full bg-now" />
                <div className="h-px bg-now" />
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </section>
  )
}
